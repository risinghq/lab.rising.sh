/** 2026-01-01. Counting from here keeps an id below 2^53, so it is a plain number. */
const EPOCH = Date.UTC(2026, 0, 1);
const SERVERS = 64;
/** Ids that one server can make in a millisecond. */
const PER_MS = 64;

/** Post ids that sort by time: milliseconds, then the server, then a count. */
export class Ids {
  private ms = 0;
  private count = 0;

  constructor(private readonly server: number) {}

  next(now = Date.now()): number {
    if (now > this.ms) {
      this.ms = now;
      this.count = 0;
    } else if (++this.count === PER_MS) {
      this.ms++;
      this.count = 0;
    }
    return idAt(this.ms) + this.server * PER_MS + this.count;
  }
}

/** The lowest id of this millisecond. */
export const idAt = (ms: number) => idsIn(ms - EPOCH);

/** How far the ids move in this time. */
export const idsIn = (ms: number) => Math.floor(ms) * SERVERS * PER_MS;

/** When the post was written, in milliseconds. */
export const timeOf = (id: number) => Math.floor(id / SERVERS / PER_MS) + EPOCH;
