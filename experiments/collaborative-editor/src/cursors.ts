import { type Change, endOf, move } from "./change";

/** Where everyone is in the text. The server and each editor keep one. */
export class Cursors {
  private readonly positions = new Map<string, number>();

  get(session: string): number | undefined {
    return this.positions.get(session);
  }

  set(session: string, position: number): void {
    this.positions.set(session, position);
  }

  remove(session: string): void {
    this.positions.delete(session);
  }

  /** Moves the cursors past a change. The one who made it, if given, is where the change ends. */
  pass(change: Change, madeBy?: string): void {
    for (const [session, position] of this.positions)
      this.positions.set(session, move(position, change));
    if (madeBy !== undefined) this.positions.set(madeBy, endOf(change));
  }

  [Symbol.iterator](): Iterator<[string, number]> {
    return this.positions.entries();
  }
}
