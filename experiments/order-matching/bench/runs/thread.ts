import { Book, fillsFor, LOCK } from "../../src/book";
import { ADD, CANCEL, play, streamOf, type SharedStream } from "../../src/stream";

declare const self: Worker;

/**
 * - `racing`: a thread takes the next order, then waits for the lock, so another thread can pass it.
 * - `queued`: a thread takes the lock, then the next order, so orders keep the exchange's sequence.
 * - `own`: each thread matches whole stocks of its own, with no lock.
 */
export type Mode = "racing" | "queued" | "own";

export interface Job {
  mode: Mode;
  thread: number;
  threads: number;
  streams: SharedStream[];
  /** The one book that `racing` and `queued` threads share. */
  book?: { memory: SharedArrayBuffer; orders: number; levels: number };
  /** [the next event to take, the start signal]. */
  control: SharedArrayBuffer;
  /** Shares each event traded, to compare with one thread's. */
  traded?: SharedArrayBuffer;
}

const NEXT = 0;
const GO = 1;

self.onmessage = ({ data: job }: MessageEvent<Job>) => {
  const control = new Int32Array(job.control);
  self.postMessage("ready");
  Atomics.wait(control, GO, 0);
  if (job.mode === "own") {
    for (let n = job.thread; n < job.streams.length; n += job.threads) {
      const stream = streamOf(job.streams[n]!);
      play(stream, Book.create(stream.ids));
    }
  } else shareOne(job, control);
  self.postMessage("done");
};

function shareOne(job: Job, control: Int32Array): void {
  const stream = streamOf(job.streams[0]!);
  const book = Book.attach(job.book!.memory, job.book!.orders, job.book!.levels);
  const traded = new Int32Array(job.traded!);
  const fills = fillsFor(stream.ids);
  const lock = book.header;
  const { kind, id, buys, price, shares } = stream;
  for (;;) {
    let event = job.mode === "racing" ? Atomics.add(control, NEXT, 1) : 0;
    while (Atomics.compareExchange(lock, LOCK, 0, 1) !== 0);
    if (job.mode === "queued") event = control[NEXT]!++;
    if (event >= stream.count) {
      Atomics.store(lock, LOCK, 0);
      return;
    }
    if (kind[event] === CANCEL) book.cancel(id[event]!, shares[event]!);
    else {
      book.submit(id[event]!, buys[event] === 1, price[event]!, shares[event]!, kind[event] === ADD, fills);
      let total = 0;
      for (let n = 0; n < fills.count; n++) total += fills.shares[n]!;
      traded[event] = total;
    }
    Atomics.store(lock, LOCK, 0);
  }
}
