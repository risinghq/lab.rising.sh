import type { Change } from "../change";
import { Order, type Piece } from "./order";
import {
  continues,
  dropFirst,
  endOf,
  type Id,
  isSame,
  lastOf,
  type Range,
  type Run,
  type Update,
  type Version,
} from "./run";

/**
 * A text that people change in separate copies. Copies that have received the
 * same updates show the same text, whatever order the updates came in. Where
 * two people typed at one spot, the order is the one of FugueMax, by Matthew
 * Weidner and Martin Kleppmann: https://arxiv.org/abs/2305.00583
 */
export class CrdtText {
  private readonly order = new Order();
  /** Each author's pieces, by clock and with no gap. */
  private readonly authors = new Map<number, Piece[]>();
  /** Updates that came before something they point at. */
  private waiting: Update = { runs: [], deleted: [] };

  /** @param author A number that no other copy uses. */
  constructor(readonly author: number) {}

  get length(): number {
    return this.order.length;
  }

  toString(): string {
    let text = "";
    for (const piece of this.order) text += piece.text ?? "";
    return text;
  }

  /** The runs in the order of the text, the deleted ones too. */
  runs(): Run[] {
    return Array.from(this.order, ({ block: _, ...run }) => run);
  }

  version(): Version {
    return new Map(
      Array.from(this.authors, ([author]) => [author, this.countOf(author)]),
    );
  }

  /** Makes a change in this copy, and returns what the other copies need. */
  edit(change: Change): Update {
    const update: Update = { runs: [], deleted: [] };
    let at = 0;
    for (const part of change)
      if (typeof part === "string") {
        update.runs.push(this.type(at, part));
        at += part.length;
      } else if (part > 0) at += part;
      else update.deleted.push(...this.erase(at, -part));
    return update;
  }

  /** What a copy at that version misses. */
  since(version: Version = new Map()): Update {
    const update: Update = { runs: [], deleted: [] };
    for (const [author, pieces] of this.authors) {
      const known = version.get(author) ?? 0;
      for (const piece of pieces) {
        const { clock, text } = piece;
        if (endOf(piece) > known) {
          const { block: _, ...run } = piece;
          update.runs.push(dropFirst(run, known - clock));
        }
        if (text === null && clock < known) {
          const length = Math.min(endOf(piece), known) - clock;
          addRange(update.deleted, { author, clock, length });
        }
      }
    }
    return update;
  }

  /** Takes in what another copy sent. What it already has is skipped. */
  receive(update: Update): void {
    const runs = this.placeAll([...this.waiting.runs, ...update.runs]);
    // This copy may already have a run from before it was deleted.
    const gone = update.runs.filter(({ text }) => text === null);
    const deleted = [
      ...this.waiting.deleted,
      ...update.deleted,
      ...gone,
    ].flatMap((range) => this.eraseRange(range));
    this.waiting = { runs, deleted };
  }

  private type(at: number, text: string): Run {
    const before = at > 0 ? this.order.at(at - 1) : null;
    const left = before && idAt(before.piece, before.offset);
    const run: Run = {
      author: this.author,
      clock: this.countOf(this.author),
      length: text.length,
      text,
      left,
      right: this.idAfter(before),
    };
    this.place(run);
    return run;
  }

  /** The next character in the text, deleted or not. */
  private idAfter(at: { piece: Piece; offset: number } | null): Id | null {
    if (at && at.offset + 1 < at.piece.length)
      return idAt(at.piece, at.offset + 1);
    const next = this.order.after(at && at.piece);
    return next && idAt(next, 0);
  }

  private erase(at: number, count: number): Range[] {
    const ranges: Range[] = [];
    for (let left = count; left > 0; ) {
      const { piece, offset } = this.order.at(at);
      const length = Math.min(left, piece.length - offset);
      const range = { author: piece.author, clock: piece.clock + offset, length };
      this.eraseRange(range);
      addRange(ranges, range);
      left -= length;
    }
    return ranges;
  }

  /** Deletes the characters that are here, and returns the ones that are not. */
  private eraseRange({ author, clock, length }: Range): Range[] {
    const end = clock + length;
    const known = Math.min(end, this.countOf(author));
    for (let at = clock; at < known; ) {
      const piece = this.cutBefore({ author, clock: at });
      if (endOf(piece) > known) this.cutBefore({ author, clock: known });
      at = endOf(piece);
      if (piece.text !== null) {
        this.order.update(piece, { text: null });
        this.joinAround(piece);
      }
    }
    const missing = Math.max(clock, known);
    return missing < end
      ? [{ author, clock: missing, length: end - missing }]
      : [];
  }

  /** Places every run whose neighbours are here, and returns the rest. */
  private placeAll(runs: Run[]): Run[] {
    const queues = Map.groupBy(
      runs.toSorted((a, b) => b.clock - a.clock),
      ({ author }) => author,
    );
    const closed = new Set<number>();

    /** Places an author's runs until this copy has that many of their characters. */
    const placeUntil = (author: number, count: number): void => {
      const queue = queues.get(author);
      if (!queue || closed.has(author)) return;
      closed.add(author);
      while (queue.length && this.countOf(author) < count) {
        const run = queue.at(-1)!;
        for (const id of this.missingFor(run))
          placeUntil(id.author, id.clock + 1);
        // It stays closed: nothing here can bring what it waits for.
        if (this.missingFor(run).length) return;
        queue.pop();
        const known = this.countOf(author) - run.clock;
        if (known < run.length) this.place(dropFirst(run, known));
      }
      closed.delete(author);
    };

    for (const author of queues.keys()) placeUntil(author, Infinity);
    return [...queues.values()].flat();
  }

  /** The characters that this run points at and this copy does not have. */
  private missingFor({ author, clock, left, right }: Run): Id[] {
    const before = clock > 0 ? { author, clock: clock - 1 } : null;
    return [before, left, right].flatMap((id) =>
      id && id.clock >= this.countOf(id.author) ? [id] : [],
    );
  }

  /**
   * Finds the place of a run between its two neighbours. Others may have typed
   * there too, and every copy has to choose the same order.
   */
  private place(run: Run): void {
    let after = run.left && this.cutAfter(run.left);
    const end = run.right && this.find(run.right);
    let isInside = false;
    for (
      let other = this.order.after(after);
      other && other !== end;
      other = this.order.after(other)
    ) {
      const left = this.compare(other.left, run.left, -1);
      if (left < 0) break;
      if (left === 0) {
        const right = this.compare(other.right, run.right, 1);
        if (right === 0 && run.author < other.author) break;
        isInside = right < 0;
      }
      if (!isInside) after = other;
    }
    this.add(run, after);
  }

  private add(run: Run, after: Piece | null): void {
    if (after && continues(after, run)) return this.extend(after, run);
    const pieces = this.authors.get(run.author) ?? [];
    this.authors.set(run.author, pieces);
    pieces.push(this.order.insert(run, after));
  }

  private extend(piece: Piece, { text, length }: Run): void {
    this.order.update(piece, {
      text: piece.text === null ? null : piece.text + text,
      length: piece.length + length,
    });
  }

  /** Which of two characters comes first. A null stands at the edge that `edge` names. */
  private compare(a: Id | null, b: Id | null, edge: -1 | 1): number {
    if (isSame(a, b)) return 0;
    if (!a) return edge;
    if (!b) return -edge;
    const [first, second] = [this.find(a), this.find(b)];
    if (first === second) return a.clock - b.clock;
    return this.order.isBefore(first, second) ? -1 : 1;
  }

  private countOf(author: number): number {
    const last = this.authors.get(author)?.at(-1);
    return last ? endOf(last) : 0;
  }

  private find({ author, clock }: Id): Piece {
    const pieces = this.authors.get(author)!;
    return pieces[indexOf(pieces, clock)]!;
  }

  private cutAfter({ author, clock }: Id): Piece {
    const piece = this.find({ author, clock });
    if (clock + 1 < endOf(piece)) this.cutBefore({ author, clock: clock + 1 });
    return piece;
  }

  /** The piece that starts at this character, cut off from what is before it if needed. */
  private cutBefore({ author, clock }: Id): Piece {
    const pieces = this.authors.get(author)!;
    const index = indexOf(pieces, clock);
    const piece = pieces[index]!;
    const offset = clock - piece.clock;
    if (offset === 0) return piece;
    const { block: _, ...run } = piece;
    this.order.update(piece, {
      text: piece.text && piece.text.slice(0, offset),
      length: offset,
    });
    const rest = this.order.insert(dropFirst(run, offset), piece);
    pieces.splice(index + 1, 0, rest);
    return rest;
  }

  /** A deleted piece needs no place of its own when the piece beside it can hold it. */
  private joinAround(piece: Piece): void {
    const pieces = this.authors.get(piece.author)!;
    const index = indexOf(pieces, piece.clock);
    this.join(pieces, index);
    this.join(pieces, index - 1);
  }

  private join(pieces: Piece[], index: number): void {
    const [first, second] = [pieces[index], pieces[index + 1]];
    if (!first || !second || !continues(first, second)) return;
    if (this.order.after(first) !== second) return;
    this.order.remove(second);
    this.extend(first, second);
    pieces.splice(index + 1, 1);
  }
}

const idAt = ({ author, clock }: Piece, offset: number): Id => ({
  author,
  clock: clock + offset,
});

/** The piece that holds this clock. */
function indexOf(pieces: Piece[], clock: number): number {
  let [low, high] = [0, pieces.length - 1];
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (pieces[middle]!.clock <= clock) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Adds a range, as part of the last one when they touch. */
function addRange(ranges: Range[], range: Range): void {
  const last = ranges.at(-1);
  if (last && last.author === range.author && endOf(last) === range.clock)
    last.length += range.length;
  else ranges.push({ ...range });
}
