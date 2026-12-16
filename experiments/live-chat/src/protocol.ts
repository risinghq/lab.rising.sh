/** One chat line of the stream. `at` is when the viewer wrote it, in milliseconds since 1970. */
export interface Line {
  id: number;
  at: number;
  text: string;
}

/** A moderator took line `id` down at `at`. */
export interface Removal {
  id: number;
  at: number;
}

/** What a server takes from Redis: a new line, or a removal. */
export type Change = { line: Line } | { removed: Removal };

/** What a viewer gets: lines, and removals, which every viewer must get. */
export interface Frame {
  lines: Line[];
  removed: Removal[];
}

/** Every server listens on this one Redis channel. */
export const CHANNEL = "stream";

/** Counts that the servers add up in Redis, since one bench process cannot ask each of them. */
export const COUNTS = "counts";
