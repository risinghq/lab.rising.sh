import type { Design } from "./lab";

/** The first build: count the likes on every page, with the compression most servers start with. */
const counted: Design = {
  store: "postgres",
  popularity: "popular",
  likes: "count",
  encoding: "gzip-6",
  keepMs: 0,
  processes: 8,
};
const batched: Design = { ...counted, likes: "batched" };
const fastGzip: Design = { ...batched, encoding: "gzip-1" };
const kept: Design = { ...fastGzip, keepMs: 1000 };
const sqlite: Design = { ...fastGzip, store: "sqlite", processes: 1 };

/** Each step changes one thing about the one before. */
export const STEPS = {
  countedOnFreshPosts: { ...counted, popularity: "fresh" },
  counted,
  counter: { ...counted, likes: "counter" },
  batched,
  fastGzip,
  kept,
} satisfies Record<string, Design>;

/** Other ways to send a page, against `fastGzip`. */
export const OTHER_ENCODINGS = {
  zstd: { ...batched, encoding: "zstd-1" },
  none: { ...batched, encoding: "none" },
} satisfies Record<string, Design>;

/** One process with SQLite on one CPU. */
export const ONE_CPU = {
  sqlite,
  sqliteKept: { ...sqlite, keepMs: 1000 },
} satisfies Record<string, Design>;

export const withProcesses = (processes: number): Design => ({
  ...fastGzip,
  processes,
});

export const FINAL = kept;
