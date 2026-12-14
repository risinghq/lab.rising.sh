import { type Change, growth, span, transform } from "./change";
import type { LoggedEdit } from "./store";

interface Past extends LoggedEdit {
  /** Of the text after the edit. */
  length: number;
}

/** The last edits of a document, which is what a late edit has to be moved past. */
export class History {
  private edits: Past[] = [];

  /** Starts at a version, with its length and no edits. */
  constructor(private start: { version: number; length: number }) {}

  /** Edits after this version are here. */
  get oldest(): number {
    return this.start.version;
  }

  get version(): number {
    return this.start.version + this.edits.length;
  }

  get length(): number {
    return this.at(this.version).length;
  }

  has(version: number): boolean {
    return version >= this.oldest && version <= this.version;
  }

  fits(change: Change, base: number): boolean {
    return span(change) <= this.at(base).length;
  }

  between(after: number, through: number): Past[] {
    return this.edits.slice(after - this.oldest, through - this.oldest);
  }

  /** Moves a change made on an older version to the newest one. */
  rebase(change: Change, base: number): Change {
    return this.between(base, this.version).reduce(
      (moved, past) => transform(moved, past.change, false),
      change,
    );
  }

  add(session: string, change: Change): Past {
    const edit = {
      version: this.version + 1,
      session,
      change,
      length: this.length + growth(change),
    };
    this.edits.push(edit);
    return edit;
  }

  forget(through: number): void {
    const start = this.at(through);
    this.edits = this.between(through, this.version);
    this.start = { version: start.version, length: start.length };
  }

  private at(version: number): { version: number; length: number } {
    return version === this.oldest
      ? this.start
      : this.edits[version - this.oldest - 1]!;
  }
}
