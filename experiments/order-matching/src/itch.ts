import { createReadStream } from "node:fs";
import { createGunzip } from "node:zlib";

/**
 * Nasdaq TotalView-ITCH 5.0, as Nasdaq's sample files hold it: each message is
 * a 2-byte big-endian length and then the message. Integers are big-endian and
 * unsigned. Prices have four decimals, so 10.05 dollars is 100500.
 */
export type Visit = (data: Buffer, at: number) => void;

/** Calls `visit` with each message of a file, gzipped or not, in the order of the file. */
export async function readItch(path: string, visit: Visit): Promise<void> {
  const file = createReadStream(path, { highWaterMark: 1 << 22 });
  const chunks = path.endsWith(".gz") ? file.pipe(createGunzip({ chunkSize: 1 << 22 })) : file;
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of chunks as AsyncIterable<Buffer>) {
    const data = rest.length ? Buffer.concat([rest, chunk]) : chunk;
    let at = 0;
    while (at + 2 <= data.length) {
      const length = data.readUInt16BE(at);
      if (at + 2 + length > data.length) break;
      visit(data, at + 2);
      at += 2 + length;
    }
    rest = data.subarray(at);
  }
  if (rest.length) throw new Error(`the file ends inside a message (${rest.length} bytes left)`);
}

/** The field offsets of the messages we read, counted from the message type. */
export const type = (data: Buffer, at: number): string => String.fromCharCode(data[at]!);
export const locate = (data: Buffer, at: number): number => data.readUInt16BE(at + 1);
/** Nanoseconds since midnight. */
export const time = (data: Buffer, at: number): number => data.readUIntBE(at + 5, 6);
/** Order reference numbers grow through the day and stay far below 2^53. */
export const reference = (data: Buffer, at: number): number =>
  data.readUInt32BE(at) * 2 ** 32 + data.readUInt32BE(at + 4);

/** R: which stock a locate number stands for. */
export const symbol = (data: Buffer, at: number): string =>
  data.toString("latin1", at + 11, at + 19).trimEnd();

/** A and F: an order that rests on the book. */
export const added = (data: Buffer, at: number) => ({
  reference: reference(data, at + 11),
  buys: data[at + 19] === 66, // "B"
  shares: data.readUInt32BE(at + 20),
  price: data.readUInt32BE(at + 32),
});

/** E and C: shares of a resting order that traded. C trades at a price of its own. */
export const executed = (data: Buffer, at: number) => ({
  reference: reference(data, at + 11),
  shares: data.readUInt32BE(at + 19),
});

/** X: shares taken off an order. */
export const cancelled = (data: Buffer, at: number) => ({
  reference: reference(data, at + 11),
  shares: data.readUInt32BE(at + 19),
});

/** D: an order taken off the book. */
export const deleted = (data: Buffer, at: number) => reference(data, at + 11);

/** U: an order replaced by a new one, which keeps its side and stock and loses its place. */
export const replaced = (data: Buffer, at: number) => ({
  old: reference(data, at + 11),
  reference: reference(data, at + 19),
  shares: data.readUInt32BE(at + 27),
  price: data.readUInt32BE(at + 31),
});
