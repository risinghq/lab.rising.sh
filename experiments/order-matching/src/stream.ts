import { Book, fillsFor, type Fills } from "./book";

/** What an event asks of the book. */
export const ADD = 0;
/** An order that trades what it can and leaves nothing on the book. */
export const TAKE = 1;
export const CANCEL = 2;

/** All shares of an order, for a cancel that takes it off whole. */
export const ALL = 2 ** 31 - 1;

/** One stock's orders as columns, in the order the exchange took them. */
export interface Stream {
  symbol: string;
  count: number;
  kind: Int32Array;
  /** The order's id, which the book uses as its slot. A take has none. */
  id: Int32Array;
  buys: Int32Array;
  price: Int32Array;
  shares: Int32Array;
  /** Nanoseconds since midnight, from the exchange. */
  time: Float64Array;
  /** How many ids the stream hands out. */
  ids: number;
  /** When the exchange took each order off whole, or NaN. */
  deletedAt: Float64Array;
}

const COLUMNS = ["kind", "id", "buys", "price", "shares"] as const;

export async function saveStream(path: string, stream: Stream): Promise<void> {
  // The 8-byte columns go first, so each one starts on a multiple of 8 whatever the count.
  const parts = [stream.time.subarray(0, stream.count), stream.deletedAt, ...COLUMNS.map((name) => stream[name].subarray(0, stream.count))];
  await Bun.write(`${path}.json`, JSON.stringify({ symbol: stream.symbol, count: stream.count, ids: stream.ids }));
  await Bun.write(path, new Blob(parts.map((part) => new Uint8Array(part.buffer as ArrayBuffer, part.byteOffset, part.byteLength))));
}

/** What a thread needs to see a saved stream without its own copy. */
export interface SharedStream {
  symbol: string;
  count: number;
  ids: number;
  memory: SharedArrayBuffer;
}

/** Reads a saved stream into shared memory, so worker threads can read it too. */
export async function loadStream(path: string): Promise<SharedStream> {
  const about = await Bun.file(`${path}.json`).json();
  const bytes = new Uint8Array(await Bun.file(path).arrayBuffer());
  const memory = new SharedArrayBuffer(bytes.byteLength);
  new Uint8Array(memory).set(bytes);
  return { symbol: about.symbol, count: about.count, ids: about.ids, memory };
}

export function streamOf({ symbol, count, ids, memory: bytes }: SharedStream): Stream {
  const time = new Float64Array(bytes, 0, count);
  const deletedAt = new Float64Array(bytes, count * 8, ids);
  let at = (count + ids) * 8;
  const int32 = () => {
    const view = new Int32Array(bytes, at, count);
    at += count * 4;
    return view;
  };
  const [kind, id, buys, price, shares] = COLUMNS.map(int32) as [Int32Array, Int32Array, Int32Array, Int32Array, Int32Array];
  return { symbol, count, kind, id, buys, price, shares, time, ids, deletedAt };
}

/** Feeds a stream to a book, from event `from` up to `to`. `onFills` sees the trades of each event. */
export function play(
  stream: Stream,
  book: Book,
  fills: Fills = fillsFor(stream.ids),
  from = 0,
  to = stream.count,
  onFills?: (event: number, fills: Fills) => void,
): void {
  const { kind, id, buys, price, shares } = stream;
  for (let event = from; event < to; event++) {
    const what = kind[event];
    if (what === CANCEL) {
      book.cancel(id[event]!, shares[event]!);
      continue;
    }
    book.submit(id[event]!, buys[event] === 1, price[event]!, shares[event]!, what === ADD, fills);
    if (onFills && fills.count) onFills(event, fills);
  }
}

/** A running checksum of trades, so two runs can show they made the same ones in the same sequence. */
export class TradeSum {
  trades = 0;
  shares = 0;
  sum = 0;

  add(fills: Fills): void {
    for (let n = 0; n < fills.count; n++) {
      this.trades++;
      this.shares += fills.shares[n]!;
      this.sum = (Math.imul(this.sum ^ fills.order[n]!, 0x01000193) + fills.shares[n]! * 31 + fills.price[n]!) | 0;
    }
  }
}
