import { Book, fillsFor } from "../../src/book";
import { ADD, CANCEL, play, streamOf, TradeSum, type Stream } from "../../src/stream";
import type { Lab } from "../lab";
import { ROUNDS } from "../settings";

/** Event times in whole nanoseconds, up to 100 µs; slower ones count as 100 µs. */
class Nanos {
  private readonly counts = new Uint32Array(100_001);
  private total = 0;

  add(ns: number): void {
    this.counts[Math.min(Math.round(ns), 100_000)]!++;
    this.total++;
  }

  at(share: number): number {
    let left = Math.ceil(this.total * share);
    return this.counts.findIndex((count) => (left -= count) <= 0);
  }
}

/** Matches each stock's day on one thread, the whole day at once and then one event at a time. */
export async function speed(lab: Lab) {
  return lab.stocks.map(({ symbol, stream: shared }) => {
    const stream = streamOf(shared);
    const rounds = [];
    for (let round = 0; round < ROUNDS; round++) {
      const book = Book.create(stream.ids);
      const sum = new TradeSum();
      const start = Bun.nanoseconds();
      play(stream, book, fillsFor(stream.ids), 0, stream.count, (_, fills) => sum.add(fills));
      const ns = Bun.nanoseconds() - start;
      rounds.push({ eventsPerSecond: Math.round(stream.count / (ns / 1e9)), trades: sum.trades, shares: sum.shares, sum: sum.sum });
    }
    return { symbol, events: stream.count, bookMb: Math.round(Book.create(stream.ids).memory.byteLength / 2 ** 20), rounds, ...eachEvent(stream) };
  });
}

/** Times every event alone. The clock read itself costs time, so an empty event is timed too. */
function eachEvent(stream: Stream) {
  const book = Book.create(stream.ids);
  const fills = fillsFor(stream.ids);
  const { kind, id, buys, price, shares } = stream;
  const timed = new Nanos();
  const empty = new Nanos();
  for (let event = 0; event < stream.count; event++) {
    const start = Bun.nanoseconds();
    if (kind[event] === CANCEL) book.cancel(id[event]!, shares[event]!);
    else book.submit(id[event]!, buys[event] === 1, price[event]!, shares[event]!, kind[event] === ADD, fills);
    const middle = Bun.nanoseconds();
    const end = Bun.nanoseconds();
    timed.add(middle - start);
    empty.add(end - middle);
  }
  return {
    eventNs: Object.fromEntries([0.5, 0.99, 0.999].map((share) => [share, timed.at(share)])),
    clockNs: empty.at(0.5),
  };
}
