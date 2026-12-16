import { Histogram } from "@lab/bench-kit/histogram";
import { Book, fillsFor } from "../../src/book";
import { Journal } from "../../src/journal";
import {
  ADD,
  CANCEL,
  loadStream,
  streamOf,
  type Stream,
} from "../../src/stream";
import { ARRIVALS_PER_SECOND, BATCH_ORDERS } from "../settings";

/** Orders matched before the loop lets the disk and the network catch up. */
const TICK = 1024;

export interface PrimaryOptions {
  stream: Stream;
  events: number;
  /** Infinity sends every order at once, to find the most a second can take. */
  perSecond: number;
  batch: number;
  journal: string;
  /** The port of a copy that must hold an order before its sender hears back. */
  follower?: number;
  onStart?: () => void;
  onConfirmed?: (orders: number) => void;
}

/**
 * The engine: it matches each order as it arrives, writes it to its journal,
 * and confirms it once the journal, and the copy if there is one, hold it.
 */
export async function runPrimary({
  stream,
  events,
  perSecond,
  batch,
  journal: path,
  follower,
  onStart,
  onConfirmed,
}: PrimaryOptions) {
  const book = Book.create(stream.ids);
  const fills = fillsFor(stream.ids);
  const latency = new Histogram();
  const gap = 1000 / perSecond;
  let acked = follower === undefined ? Infinity : 0;
  let confirmed = 0;
  let start = 0;
  let finished = () => {};
  let failed = (_: Error) => {};
  const allConfirmed = new Promise<void>((resolve, reject) => {
    finished = resolve;
    failed = reject;
  });
  allConfirmed.catch(() => {});
  const advance = () => {
    const held = Math.min(journal.durable, acked);
    if (held <= confirmed) return;
    const now = performance.now();
    if (perSecond !== Infinity)
      for (let event = confirmed; event < held; event++)
        latency.add(now - (start + event * gap));
    confirmed = held;
    onConfirmed?.(held);
    if (held === events) finished();
  };
  const journal = await Journal.open(path, events, batch, advance);
  try {
    const copy =
      follower === undefined
        ? undefined
        : await connect(
            follower,
            journal,
            (orders) => {
              acked = orders;
              advance();
            },
            () => failed(new Error("the copy closed its connection")),
          );
    return await match(copy);
  } finally {
    await journal.close();
  }

  async function match(copy: Awaited<ReturnType<typeof connect>> | undefined) {
    const { kind, id, buys, price, shares } = stream;
    onStart?.();
    start = performance.now();
    let next = 0;
    while (next < events) {
      const due =
        perSecond === Infinity
          ? events
          : Math.min(events, Math.floor((performance.now() - start) / gap) + 1);
      for (const until = Math.min(due, next + TICK); next < until; next++) {
        if (kind[next] === CANCEL) book.cancel(id[next]!, shares[next]!);
        else
          book.submit(
            id[next]!,
            buys[next] === 1,
            price[next]!,
            shares[next]!,
            kind[next] === ADD,
            fills,
          );
        journal.append(
          next,
          kind[next]!,
          id[next]!,
          buys[next]!,
          price[next]!,
          shares[next]!,
        );
      }
      copy?.send();
      await new Promise((resolve) => setImmediate(resolve));
    }
    await allConfirmed;
    const seconds = (performance.now() - start) / 1000;
    copy?.close();
    return {
      ordersPerSecond: Math.round(events / seconds),
      confirmMs:
        perSecond === Infinity
          ? undefined
          : {
              0.5: latency.at(0.5),
              0.99: latency.at(0.99),
              0.999: latency.at(0.999),
            },
    };
  }
}

/** Sends the journal's orders to the copy as they come, and reads back how many it holds on disk. */
async function connect(
  port: number,
  journal: Journal,
  onAck: (orders: number) => void,
  onClose: () => void,
) {
  let sent = 0;
  let closing = false;
  const ack = new Uint8Array(4);
  let filled = 0;
  const send = () => {
    const all = journal.slice(0, journal.count);
    if (sent < all.byteLength)
      sent += Math.max(0, socket.write(all.subarray(sent)));
  };
  const socket = await Bun.connect({
    hostname: "127.0.0.1",
    port,
    socket: {
      data(_, data) {
        for (const byte of data) {
          ack[filled++] = byte;
          if (filled === 4) {
            onAck(new DataView(ack.buffer).getUint32(0, true));
            filled = 0;
          }
        }
      },
      drain: () => send(),
      close: () => {
        if (!closing) onClose();
      },
    },
  });
  return {
    send,
    close: () => {
      closing = true;
      socket.end();
    },
  };
}

/** Run alone by the failover test, so that it can be killed: bun primary.ts STREAM PORT JOURNAL EVENTS */
if (import.meta.main) {
  const [streamPath, port, journal, events] = Bun.argv.slice(2);
  const stream = streamOf(await loadStream(streamPath!));
  await runPrimary({
    stream,
    events: Number(events),
    perSecond: ARRIVALS_PER_SECOND,
    batch: BATCH_ORDERS,
    journal: journal!,
    follower: Number(port),
    onStart: () =>
      process.send!({ started: performance.timeOrigin + performance.now() }),
    onConfirmed: (orders) => process.send!({ confirmed: orders }),
  });
}
