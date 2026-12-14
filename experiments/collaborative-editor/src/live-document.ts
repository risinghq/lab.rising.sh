import { endOf, growth, move } from "./change";
import { Cursors } from "./cursors";
import type { DocumentStore, Latest } from "./store";
import { History } from "./history";
import type { Logged, LogWriter } from "./log-writer";
import {
  Closed,
  type PersonAt,
  type ToEditor,
  type ToServer,
} from "./messages";
import { shorten } from "./replay";

/** One open editor, seen from the server. */
export interface Person {
  readonly session: string;
  readonly name: string;
  /** Resolves when the connection can take more. */
  send(message: ToEditor): void | Promise<void>;
  /** From now on this person gets what the document publishes. */
  follow(): void;
  close(reason: number): void;
}

export interface LiveDocumentOptions {
  id: number;
  latest: Latest;
  store: DocumentStore;
  writer: LogWriter;
  snapshotEvery: number;
  publish: (message: ToEditor) => void;
  /** There is something to publish. */
  onNews: () => void;
  /** Nobody is here any more, or the log moved on without this server. */
  onEnd: () => void;
}

const LONGEST_TEXT = 2_000_000;
/** Edits in memory. An editor that is further behind joins again. */
const REMEMBERED = 5000;
const REPLAY_PAGE = 1000;

type Message<Kind extends string> = Extract<
  ToServer,
  Record<Kind, unknown>
>[Kind & keyof Extract<ToServer, Record<Kind, unknown>>];

/**
 * A document while people have it open. It gives edits their order, and keeps
 * the last ones but not the text. An edit has a version first, is stored next,
 * and only then published.
 */
export class LiveDocument implements Logged {
  private readonly history: History;
  private storedVersion: number;
  private publishedVersion: number;
  private snapshotVersion: number;
  private readonly people = new Map<string, Person>();
  private readonly cursors = new Cursors();
  private cursorNews = new Map<string, PersonAt>();
  private waiting: { version: number; resolve: () => void }[] = [];
  private ended = false;

  constructor(private readonly options: LiveDocumentOptions) {
    const { version } = options.latest;
    this.history = new History(options.latest);
    this.storedVersion = version;
    this.publishedVersion = version;
    this.snapshotVersion = options.latest.snapshotVersion;
  }

  /** Brings an editor from version `from` to the present, and lets it follow. */
  async join(person: Person, from: number): Promise<void> {
    if (this.ended) return person.close(Closed.again);
    this.people.get(person.session)?.close(Closed.replaced);
    this.people.set(person.session, person);

    // The replay must show whether the last edit of this session was stored.
    await this.hasStored(this.history.version);
    const here = () => this.people.get(person.session) === person;
    let at = from;
    while (here() && at < this.history.oldest) {
      const edits = await this.options.store.edits(this.options.id, {
        after: at,
        through: this.history.oldest,
        limit: REPLAY_PAGE,
      });
      if (edits[0]?.version !== at + 1) return this.refuse(person);
      const steps = shorten(edits, person.session);
      await person.send({ after: at, steps, cursors: [] });
      at = edits.at(-1)!.version;
    }
    if (!here()) return;

    // Nothing can come between these lines, so nothing is missed and nothing comes twice.
    this.publish();
    if (at > this.publishedVersion) return this.end();
    const missed = this.history.between(at, this.publishedVersion);
    void person.send({
      after: at,
      steps: shorten(missed, person.session),
      cursors: [...this.cursors].map(([session, position]) => ({
        session,
        name: this.people.get(session)?.name ?? "",
        at: position,
      })),
      live: true,
    });
    person.follow();
  }

  edit(person: Person, { base, change }: Message<"edit">): void {
    const { history } = this;
    if (!history.has(base)) return person.close(Closed.again);
    const missed = history.between(base, history.version);
    const another = missed.some(({ session }) => session === person.session);
    const tooLong = history.length + growth(change) > LONGEST_TEXT;
    // An editor sends its next edit when it has seen the last one in the log.
    if (another || tooLong || !history.fits(change, base))
      return person.close(Closed.invalid);

    const edit = history.add(person.session, history.rebase(change, base));
    this.options.writer.add(this, { documentId: this.options.id, ...edit });
  }

  moveCursor(person: Person, { base, at }: Message<"cursor">): void {
    if (!this.history.has(base)) return person.close(Closed.again);
    const position = this.history
      .between(base, this.publishedVersion)
      .reduce((place, { change }) => move(place, change), at);
    this.cursors.set(person.session, Math.min(position, this.history.length));
    this.tellCursor(person);
  }

  leave(person: Person): void {
    if (this.people.get(person.session) !== person) return;
    this.people.delete(person.session);
    this.cursors.remove(person.session);
    this.tellCursor(person);
    this.endWhenIdle();
  }

  /** Sends what is new to everyone, as one message. */
  publish(): void {
    const after = this.publishedVersion;
    const edits = this.history.between(after, this.storedVersion);
    if (!edits.length && !this.cursorNews.size) return;
    for (const { session, change } of edits) {
      this.cursors.pass(change);
      // The editors know this one from the edit itself.
      if (this.people.has(session)) this.cursors.set(session, endOf(change));
    }
    this.publishedVersion = this.storedVersion;
    this.options.publish({
      after,
      steps: edits.map(({ version, session, change }) => [
        version,
        session,
        change,
      ]),
      cursors: [...this.cursorNews.values()].map((person) => ({
        ...person,
        at: this.cursors.get(person.session) ?? null,
      })),
    });
    this.cursorNews = new Map();
    if (this.publishedVersion - this.history.oldest > 2 * REMEMBERED)
      this.history.forget(this.publishedVersion - REMEMBERED);
  }

  stored(version: number): void {
    this.storedVersion = version;
    this.waiting = this.waiting.filter((waiter) => {
      if (waiter.version <= version) waiter.resolve();
      return waiter.version > version;
    });
    this.options.onNews();
    if (version - this.snapshotVersion >= this.options.snapshotEvery)
      void this.saveSnapshot(version);
    this.endWhenIdle();
  }

  lost(): void {
    this.end();
  }

  private hasStored(version: number): Promise<void> | void {
    if (this.storedVersion >= version) return;
    const { promise, resolve } = Promise.withResolvers<void>();
    this.waiting.push({ version, resolve });
    return promise;
  }

  private async saveSnapshot(version: number) {
    const previous = this.snapshotVersion;
    this.snapshotVersion = version;
    try {
      await this.options.store.saveSnapshot(this.options.id);
    } catch (error) {
      // The log has everything, so the next edit tries again.
      this.snapshotVersion = previous;
      console.error("A snapshot was not saved:", error);
    }
  }

  private tellCursor({ session, name }: Person) {
    this.cursorNews.set(session, { session, name, at: null });
    this.options.onNews();
  }

  private refuse(person: Person) {
    person.close(Closed.tooOld);
    this.leave(person);
  }

  private endWhenIdle() {
    if (!this.people.size && this.storedVersion === this.history.version)
      this.end();
  }

  /** Everyone joins again, and whoever opens the document next reads the log. */
  private end() {
    if (this.ended) return;
    this.ended = true;
    this.options.onEnd();
    const people = [...this.people.values()];
    this.people.clear();
    for (const person of people) person.close(Closed.again);
    for (const { resolve } of this.waiting) resolve();
  }
}
