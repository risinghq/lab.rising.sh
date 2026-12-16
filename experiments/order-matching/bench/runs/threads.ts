import { Book, fillsFor } from "../../src/book";
import { play, streamOf, type SharedStream } from "../../src/stream";
import type { Lab } from "../lab";
import { THREADS } from "../settings";
import type { Job, Mode } from "./thread";

/**
 * Several threads on the busiest stock's one book, against several threads with
 * stocks of their own. Orders that traded other shares than on one thread
 * count as wrong.
 */
export async function threads(lab: Lab) {
  const busiest = lab.stocks[0]!.stream;
  const expected = tradedAlone(busiest);
  const totalEvents = lab.stocks.reduce((total, stock) => total + stock.stream.count, 0);
  const rows = [];
  for (const count of THREADS) {
    for (const mode of ["racing", "queued"] as const) {
      const book = Book.create(busiest.ids);
      const traded = new SharedArrayBuffer(busiest.count * 4);
      const seconds = await run(mode, count, { streams: [busiest], book: { memory: book.memory, orders: book.orders, levels: book.levels }, traded });
      const got = new Int32Array(traded);
      let wrong = 0;
      for (let event = 0; event < busiest.count; event++) if (got[event] !== expected[event]) wrong++;
      rows.push({ mode, threads: count, eventsPerSecond: Math.round(busiest.count / seconds), wrong });
    }
    const seconds = await run("own", count, { streams: lab.stocks.map((stock) => stock.stream) });
    rows.push({ mode: "own", threads: count, eventsPerSecond: Math.round(totalEvents / seconds), wrong: 0 });
  }
  return { symbol: lab.stocks[0]!.symbol, events: busiest.count, stocks: lab.stocks.length, rows };
}

function tradedAlone(shared: SharedStream): Int32Array {
  const stream = streamOf(shared);
  const traded = new Int32Array(stream.count);
  play(stream, Book.create(stream.ids), fillsFor(stream.ids), 0, stream.count, (event, fills) => {
    let total = 0;
    for (let n = 0; n < fills.count; n++) total += fills.shares[n]!;
    traded[event] = total;
  });
  return traded;
}

/** Starts the threads, lets them go at once, and returns the seconds until the last one ends. */
async function run(mode: Mode, count: number, job: Pick<Job, "streams" | "book" | "traded">): Promise<number> {
  const control = new SharedArrayBuffer(8);
  const workers = Array.from({ length: count }, () => new Worker(new URL("./thread.ts", import.meta.url).href));
  const said = (word: string) => Promise.all(workers.map((worker) => new Promise<void>((resolve, reject) => {
    worker.addEventListener("message", ({ data }) => data === word && resolve());
    worker.addEventListener("error", (error) => reject(error));
  })));
  const ready = said("ready");
  const done = said("done");
  workers.forEach((worker, thread) => worker.postMessage({ ...job, mode, thread, threads: count, control } satisfies Job));
  await ready;
  const start = Bun.nanoseconds();
  const flags = new Int32Array(control);
  Atomics.store(flags, 1, 1);
  Atomics.notify(flags, 1);
  await done;
  const seconds = (Bun.nanoseconds() - start) / 1e9;
  workers.forEach((worker) => worker.terminate());
  return seconds;
}
