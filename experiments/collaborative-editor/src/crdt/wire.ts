import { endOf, type Id, isSame, type Range, type Update } from "./run";

// What the first number of a run says beside its length.
const DELETED = 1;
const LEFT = 2;
const RIGHT = 4;
const FOLLOWS = 8;
const FLAGS = 16;

/**
 * An update as bytes. Numbers below 128 take one byte. The text of all runs
 * stands together at the end, so that a typed word costs what its letters cost.
 */
export function encode({ runs, deleted }: Update): Uint8Array {
  const out = new Writer();
  const authors = [...new Set([...runs, ...deleted].flatMap(authorsOf))];
  const indexOf = new Map(authors.map((author, index) => [author, index]));
  const id = ({ author, clock }: Id) => {
    out.number(indexOf.get(author)!);
    out.number(clock);
  };
  out.number(authors.length);
  authors.forEach((author) => out.number(author));

  out.number(runs.length);
  let end: Id | null = null;
  for (const run of runs) {
    const { author, clock, length, text, left, right } = run;
    const starts = !isSame(end, { author, clock });
    // Most runs stand behind their author's previous character.
    const follows = isSame(left, { author, clock: clock - 1 });
    out.number(starts ? 1 : 0);
    if (starts) id(run);
    out.number(
      length * FLAGS +
        (text === null ? DELETED : 0) +
        (left && !follows ? LEFT : 0) +
        (right ? RIGHT : 0) +
        (follows ? FOLLOWS : 0),
    );
    if (left && !follows) id(left);
    if (right) id(right);
    end = { author, clock: endOf(run) };
  }

  out.number(deleted.length);
  let last: Range = { author: -1, clock: 0, length: 0 };
  for (const range of deleted) {
    const isNew = range.author !== last.author || range.clock < endOf(last);
    // Ranges of one author rise, so the gap between two is a small number.
    out.number(isNew ? indexOf.get(range.author)! + 1 : 0);
    out.number(isNew ? range.clock : range.clock - endOf(last));
    out.number(range.length);
    last = range;
  }
  return out.finish(runs.map(({ text }) => text ?? "").join(""));
}

export function decode(bytes: Uint8Array): Update {
  const input = new Reader(bytes);
  const authors = input.list(() => input.number());
  const id = (): Id => ({
    author: authors[input.number()]!,
    clock: input.number(),
  });

  let next: Id = { author: 0, clock: 0 };
  const runs = input.list(() => {
    if (input.number()) next = id();
    const { author, clock } = next;
    const head = input.number();
    const length = Math.floor(head / FLAGS);
    const run = {
      author,
      clock,
      length,
      text: head & DELETED ? null : "",
      left: head & FOLLOWS ? { author, clock: clock - 1 } : head & LEFT ? id() : null,
      right: head & RIGHT ? id() : null,
    };
    next = { author, clock: clock + length };
    return run;
  });

  let last: Range = { author: 0, clock: 0, length: 0 };
  const deleted = input.list(() => {
    const index = input.number();
    const clock = input.number();
    last = {
      author: index ? authors[index - 1]! : last.author,
      clock: index ? clock : clock + endOf(last),
      length: input.number(),
    };
    return last;
  });

  const text = input.rest();
  let at = 0;
  for (const run of runs)
    if (run.text !== null) run.text = text.slice(at, (at += run.length));
  return { runs, deleted };
}

const authorsOf = (part: Range & { left?: Id | null; right?: Id | null }) =>
  [part, part.left, part.right].flatMap((id) => (id ? [id.author] : []));

class Writer {
  private readonly bytes: number[] = [];

  /** Seven bits to a byte. The eighth says that more follow. */
  number(value: number): void {
    let left = value;
    while (left > 127) {
      this.bytes.push((left % 128) + 128);
      left = Math.floor(left / 128);
    }
    this.bytes.push(left);
  }

  finish(text: string): Uint8Array {
    const tail = new TextEncoder().encode(text);
    const all = new Uint8Array(this.bytes.length + tail.length);
    all.set(this.bytes);
    all.set(tail, this.bytes.length);
    return all;
  }
}

class Reader {
  private at = 0;

  constructor(private readonly bytes: Uint8Array) {}

  number(): number {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      const byte = this.bytes[this.at++];
      if (byte === undefined) throw new RangeError("The update is cut short");
      value += (byte % 128) * scale;
      if (byte < 128) return value;
    }
  }

  list<T>(item: () => T): T[] {
    const items: T[] = [];
    for (let left = this.number(); left > 0; left--) items.push(item());
    return items;
  }

  rest(): string {
    return new TextDecoder().decode(this.bytes.subarray(this.at));
  }
}
