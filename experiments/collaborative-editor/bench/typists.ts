/** One load process of people who type. It has the version of each text, but not the text. */
import { Histogram } from "@lab/bench-kit/histogram";
import type { LoaderResult, LoaderSettings } from "@lab/bench-kit/loader";
import type { ToEditor, ToServer } from "../src/messages";

export interface Typing {
  /** How many of these processes there are. */
  loaders: number;
  documents: number[];
  /** Editors on each document. */
  people: number;
  /** How many of them type. The others read. */
  typists: number;
  /** Length of the text at the start. */
  length: number;
}

const OPENING_AT_ONCE = 100;
/** Ports run out on one address, so the connections go to many. */
const PER_ADDRESS = 5000;
/** One edit in this many carries the time it was made, for whoever receives it. */
const STAMPED = 5;
const LAST_EDITS_MS = 5000;

const now = () => performance.timeOrigin + performance.now();

class Seen {
  readonly delay = new Histogram();
  countFrom = Infinity;
  messages = 0;
  edits = 0;
  bytes = 0;
  sent = 0;
  closed = 0;
}

class Person {
  private readonly session = crypto.randomUUID();
  private socket!: WebSocket;
  private version = 0;
  /** Typed, and not sent. It waits for the edit before it. */
  private unsent = "";
  inFlight = false;

  constructor(
    private readonly length: number,
    private readonly seen: Seen,
  ) {}

  open(url: string): Promise<void> {
    const live = Promise.withResolvers<void>();
    this.socket = new WebSocket(url);
    this.socket.onopen = () =>
      this.send({ join: { session: this.session, name: "Typist", from: 0 } });
    this.socket.onmessage = ({ data }) => {
      const message: ToEditor = JSON.parse(data);
      this.receive(message, data.length);
      if (message.live) live.resolve();
    };
    this.socket.onclose = ({ code }) => {
      this.seen.closed++;
      live.reject(new Error(`A person could not join: ${code}`));
    };
    return live.promise;
  }

  type(text: string): void {
    this.unsent += text;
    if (!this.inFlight) this.sendUnsent();
  }

  private receive({ after, steps }: ToEditor, bytes: number) {
    this.version = steps.at(-1)?.[0] ?? after;
    const time = now();
    const counted = time >= this.seen.countFrom;
    if (counted) {
      this.seen.messages++;
      this.seen.edits += steps.length;
      this.seen.bytes += bytes;
    }
    for (const [, session, change] of steps) {
      if (session === this.session) this.inFlight = false;
      else if (counted) this.readStamps(change.at(-1), time);
    }
    if (!this.inFlight && this.unsent) this.sendUnsent();
  }

  private readStamps(inserted: unknown, time: number) {
    if (typeof inserted !== "string" || !inserted.includes("~")) return;
    for (const [, stamp] of inserted.matchAll(/~([\d.]+);/g))
      if (Number(stamp) >= this.seen.countFrom)
        this.seen.delay.add(time - Number(stamp));
  }

  private sendUnsent() {
    const at = 1 + Math.floor(Math.random() * this.length);
    this.send({
      edit: { base: this.version, change: [at, this.unsent] },
    });
    this.unsent = "";
    this.inFlight = true;
    if (now() >= this.seen.countFrom) this.seen.sent++;
  }

  private send(message: ToServer) {
    this.socket.send(JSON.stringify(message));
  }
}

const settings: LoaderSettings<Typing> = JSON.parse(Bun.env.LOADER!);
const started = new Promise<number>((resolve) =>
  process.once("message", resolve),
);
const seen = new Seen();
const typists = await openAll(settings, seen);
process.send!("ready");
process.send!(await run(settings, typists, seen, await started));

/** Opens this process's share of the people, and returns those who type. */
async function openAll(
  { index, port, connections, traffic }: LoaderSettings<Typing>,
  seen: Seen,
): Promise<Person[]> {
  const { documents, people, loaders, length } = traffic;
  const typists: Person[] = [];
  for (let n = 0; n < connections; n += OPENING_AT_ONCE) {
    const opening: Promise<void>[] = [];
    for (let i = n; i < Math.min(n + OPENING_AT_ONCE, connections); i++) {
      const place = i * loaders + index;
      const document = documents[Math.floor(place / people)];
      if (document === undefined) continue;
      const person = new Person(length, seen);
      const address = `127.0.${index + 1}.${1 + Math.floor(i / PER_ADDRESS)}`;
      opening.push(
        person.open(`ws://${address}:${port}/docs/${document}/live`),
      );
      if (place % people < traffic.typists) typists.push(person);
    }
    await Promise.all(opening);
  }
  return typists;
}

/** The people take turns, so each types at a steady pace. */
async function run(
  { index, perSecond, warmSeconds, seconds, traffic }: LoaderSettings<Typing>,
  typists: Person[],
  seen: Seen,
  startAt: number,
): Promise<LoaderResult> {
  const lag = new Histogram();
  const total = Math.round(perSecond * (warmSeconds + seconds));
  const dueMs = (n: number) =>
    ((n + index / traffic.loaders) / perSecond) * 1000;
  seen.countFrom = startAt + warmSeconds * 1000;
  for (let n = 0; n < total;) {
    for (; n < total && startAt + dueMs(n) <= now(); n++) {
      const late = now() - startAt - dueMs(n);
      if (now() >= seen.countFrom) lag.add(late);
      // The stamp is when the key was due, so a late load shows.
      const stamp = n % STAMPED === 0 ? `~${(now() - late).toFixed(1)};` : "x";
      typists[n % typists.length]!.type(stamp);
    }
    await nextTurn();
  }
  const { messages, edits, bytes, sent, closed } = seen;
  const giveUpAt = now() + LAST_EDITS_MS;
  const waiting = () => typists.filter(({ inFlight }) => inFlight).length;
  while (waiting() && now() < giveUpAt) await Bun.sleep(5);
  const statuses = { messages, edits, bytes, sent, closed, lost: waiting() };
  return { statuses, latency: seen.delay.buckets, lag: lag.buckets };
}

// Lets the messages that are waiting come in before more edits go out.
function nextTurn() {
  return new Promise((resolve) => setImmediate(resolve));
}
