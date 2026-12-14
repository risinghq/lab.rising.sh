/**
 * One edit of a text, read from its start. A number above zero keeps that many
 * characters, a number below zero deletes them, and a string is inserted. What
 * comes after the last part stays. `[10, "x"]` inserts an x at position 10.
 */
export type Change = Part[];
type Part = number | string;

export function isChange(value: unknown): value is Change {
  return Array.isArray(value) && value.every(isPart);
}

function isPart(value: unknown): boolean {
  // Half of a surrogate pair does not survive UTF-8, and Postgres stores no zero character.
  if (typeof value === "string")
    return value !== "" && value.isWellFormed() && !value.includes("\0");
  return Number.isSafeInteger(value) && value !== 0;
}

/** Characters of the text that the change reads. A shorter text cannot take it. */
export function span(change: Change): number {
  return change.reduce<number>(
    (sum, part) => sum + (typeof part === "string" ? 0 : Math.abs(part)),
    0,
  );
}

/** How many characters longer the change makes the text. */
export function growth(change: Change): number {
  return change.reduce<number>(
    (sum, part) =>
      sum + (typeof part === "string" ? part.length : Math.min(part, 0)),
    0,
  );
}

export function apply(text: string, change: Change): string {
  let result = "";
  let at = 0;
  for (const part of change) {
    if (typeof part === "string") result += part;
    else {
      if (part > 0) result += text.slice(at, at + part);
      at += Math.abs(part);
    }
  }
  return result + text.slice(at);
}

/**
 * One change that does what `first` and then `second` do.
 *
 * An insert stays on its side of a delete. `[-1, "x"]` and `["x", -1]` give the
 * same text, but someone else's insert in front of the deleted character
 * belongs before the x in one of them and after it in the other.
 */
export function compose(first: Change, second: Change): Change {
  const a = new Reader(first);
  const b = new Reader(second);
  const result = new Writer();
  while (!a.done || !b.done) {
    if (b.inserts) result.add(b.take());
    else if (a.deletes) result.add(a.take());
    else {
      const length = Math.min(a.length, b.length);
      const made = a.take(length);
      const deleted = b.deletes;
      b.take(length);
      if (!deleted) result.add(made);
      else if (typeof made === "number") result.add(-made);
    }
  }
  return result.change();
}

/** Joins a list in pairs, so that a long list does not copy its first changes again and again. */
export function composeAll(changes: Change[]): Change {
  let left = changes;
  while (left.length > 1) {
    const joined: Change[] = [];
    for (let i = 0; i < left.length; i += 2)
      joined.push(
        i + 1 < left.length ? compose(left[i]!, left[i + 1]!) : left[i]!,
      );
    left = joined;
  }
  return left[0] ?? [];
}

/**
 * `change` and `other` were made on the same text. Returns `change` for the text
 * that already has `other`. When both insert at one spot, `wins` says that the
 * text of `change` goes first.
 */
export function transform(
  change: Change,
  other: Change,
  wins: boolean,
): Change {
  const a = new Reader(change);
  const b = new Reader(other);
  const result = new Writer();
  while (!a.done) {
    if (a.inserts && (wins || !b.inserts)) result.add(a.take());
    else if (b.inserts) result.add(b.take().toString().length);
    else {
      const length = Math.min(a.length, b.length);
      const part = a.take(length);
      if (!b.deletes) result.add(part);
      b.take(length);
    }
  }
  return result.change();
}

/** Where a cursor at `position` is after the change. An insert at the cursor leaves it in place. */
export function move(position: number, change: Change): number {
  let read = 0;
  let moved = position;
  for (const part of change) {
    if (read >= position) break;
    if (typeof part === "string") moved += part.length;
    else {
      if (part < 0) moved -= Math.min(-part, position - read);
      read += Math.abs(part);
    }
  }
  return moved;
}

/** Where the cursor of the person who made the change is: after its last insert or delete. */
export function endOf(change: Change): number {
  let at = 0;
  let end = 0;
  for (const part of change) {
    if (typeof part === "string") end = at += part.length;
    else if (part > 0) at += part;
    else end = at;
  }
  return end;
}

/** Hands out a change piece by piece. Past its end everything is kept. */
class Reader {
  private index = 0;
  /** Characters of the current part that were handed out. */
  private taken = 0;

  constructor(private readonly parts: Change) {}

  get done(): boolean {
    return this.index >= this.parts.length;
  }

  get inserts(): boolean {
    return typeof this.parts[this.index] === "string";
  }

  get deletes(): boolean {
    return (this.parts[this.index] as number) < 0;
  }

  /** Characters left in the current part. */
  get length(): number {
    const part = this.parts[this.index];
    if (part === undefined) return Infinity;
    return (
      (typeof part === "string" ? part.length : Math.abs(part)) - this.taken
    );
  }

  take(length = this.length): Part {
    const part = this.parts[this.index];
    if (part === undefined) return length;
    const from = this.taken;
    if (length === this.length) {
      this.index++;
      this.taken = 0;
    } else this.taken += length;
    if (typeof part === "string") return part.slice(from, from + length);
    return part < 0 ? -length : length;
  }
}

/** Builds a change, and joins neighbours of one kind. */
class Writer {
  private readonly parts: Change = [];

  add(part: Part): void {
    const last = this.parts.at(-1);
    if (typeof part === "string" && typeof last === "string")
      this.parts[this.parts.length - 1] = last + part;
    else if (
      typeof part === "number" &&
      typeof last === "number" &&
      part > 0 === last > 0
    )
      this.parts[this.parts.length - 1] = last + part;
    else this.parts.push(part);
  }

  change(): Change {
    if ((this.parts.at(-1) as number) > 0) this.parts.pop();
    return this.parts;
  }
}
