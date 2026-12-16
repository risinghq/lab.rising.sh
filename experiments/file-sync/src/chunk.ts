/** A part of a file: where it starts, how long it is, and the SHA-256 of its bytes. */
export interface Part {
  start: number;
  length: number;
  hash: string;
}

/** Ends of parts cut every `size` bytes. */
export function fixedEnds(bytes: Uint8Array, size: number): number[] {
  const ends: number[] = [];
  for (let end = size; end < bytes.length; end += size) ends.push(end);
  if (bytes.length) ends.push(bytes.length);
  return ends;
}

/** One random 32-bit number for each byte value, the same on every computer. */
const GEAR = (() => {
  const table = new Uint32Array(256);
  let seed = 0x2545f491;
  for (let i = 0; i < 256; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    table[i] = seed >>> 0;
  }
  return table;
})();

/**
 * Ends of parts cut where the content says so. A gear hash of the last 32 bytes is checked at
 * every byte after the shortest length, and a part ends where the hash is below a threshold. One
 * place in `average - min` qualifies, so parts are about `average` long. A cut depends only on
 * the bytes just before it, so an inserted word moves the cuts after it together with the text.
 */
export function contentEnds(bytes: Uint8Array, average: number): number[] {
  const min = average / 4;
  const max = average * 4;
  const threshold = Math.floor(2 ** 32 / (average - min));
  const ends: number[] = [];
  let start = 0;
  let hash = 0;
  for (let i = 0; i < bytes.length; i++) {
    hash = ((hash << 1) + GEAR[bytes[i]!]!) >>> 0;
    const length = i + 1 - start;
    if (length < min) continue;
    if (hash < threshold || length >= max) {
      ends.push(i + 1);
      start = i + 1;
    }
  }
  if (start < bytes.length) ends.push(bytes.length);
  return ends;
}

/** The parts between the ends, each with its hash. */
export function parts(bytes: Uint8Array, ends: number[]): Part[] {
  let start = 0;
  return ends.map((end) => {
    const part = { start, length: end - start, hash: sha256(bytes.subarray(start, end)) };
    start = end;
    return part;
  });
}

export const sha256 = (bytes: Uint8Array) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
