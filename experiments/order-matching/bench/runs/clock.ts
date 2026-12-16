import { Book, fillsFor } from "../../src/book";
import { ADD, ALL, CANCEL, play, streamOf, type Stream } from "../../src/stream";
import type { Lab } from "../lab";
import { CLOCK_WINDOW_SECONDS, CLOCK_WINDOW_START } from "../settings";

/** Whose clock says when an order expires. */
type Clock = "log" | "live" | "fast";

/**
 * Each order the exchange deleted in the window instead expires on its own at
 * the same moment, so the engine must read a clock to expire it. The time
 * written on each order gives the same trades on every run. The machine's
 * clock gives other trades on each run, even at the day's own pace.
 */
export async function clock(lab: Lab) {
  const stream = streamOf(lab.stocks[0]!.stream);
  const window = windowOf(stream);
  const reference = await replay(stream, window, "log");
  const variants = [];
  for (const [clock, runs] of [["log", 2], ["live", 2], ["fast", 1]] as const) {
    for (let run = 0; run < runs; run++) {
      const { traded, expired } = await replay(stream, window, clock);
      let differ = 0;
      for (let n = 0; n < traded.length; n++) if (traded[n] !== reference.traded[n]) differ++;
      variants.push({ clock, run, expired, differ });
    }
  }
  return { symbol: stream.symbol, start: CLOCK_WINDOW_START, seconds: CLOCK_WINDOW_SECONDS, events: window.to - window.from, expiries: window.expiries.length, variants };
}

interface Window {
  from: number;
  to: number;
  /** Orders the exchange deleted in the window, by the time of the delete. */
  expiries: number[];
}

function windowOf(stream: Stream): Window {
  const start = CLOCK_WINDOW_START * 1e9;
  const end = start + CLOCK_WINDOW_SECONDS * 1e9;
  const from = stream.time.findIndex((time) => time >= start);
  let to = from;
  while (to < stream.count && stream.time[to]! < end) to++;
  const expiries = [];
  for (let id = 0; id < stream.ids; id++) {
    const at = stream.deletedAt[id]!;
    if (at >= start && at < end) expiries.push(id);
  }
  expiries.sort((a, b) => stream.deletedAt[a]! - stream.deletedAt[b]!);
  return { from, to, expiries };
}

/** Plays the day up to the window as it was, then the window with expiries in place of deletes. */
async function replay(stream: Stream, { from, to, expiries }: Window, clock: Clock) {
  const book = Book.create(stream.ids);
  const fills = fillsFor(stream.ids);
  play(stream, book, fills, 0, from);
  const { kind, id, buys, price, shares, time, deletedAt } = stream;
  const traded = new Int32Array(to - from);
  const startNs = CLOCK_WINDOW_START * 1e9;
  const wallStart = Bun.nanoseconds();
  let next = 0;
  for (let event = from; event < to; event++) {
    if (clock === "live") {
      const wait = (time[event]! - startNs - (Bun.nanoseconds() - wallStart)) / 1e6;
      if (wait >= 1) await Bun.sleep(wait);
    }
    const now = clock === "log" ? time[event]! : startNs + (Bun.nanoseconds() - wallStart);
    while (next < expiries.length && deletedAt[expiries[next]!]! <= now) book.cancel(expiries[next++]!, ALL);
    if (kind[event] === CANCEL) {
      if (shares[event] !== ALL || time[event] !== deletedAt[id[event]!]) book.cancel(id[event]!, shares[event]!);
      continue;
    }
    book.submit(id[event]!, buys[event] === 1, price[event]!, shares[event]!, kind[event] === ADD, fills);
    let total = 0;
    for (let n = 0; n < fills.count; n++) total += fills.shares[n]!;
    traded[event - from] = total;
  }
  return { traded, expired: next };
}
