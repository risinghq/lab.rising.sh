/** Remembers which addresses the crawler has found. */
export interface Seen {
  /** Records `url` and says whether it was new. */
  addNew(url: string): boolean;
  readonly bytes: number;
}

/**
 * A Bloom filter: `bitsPerKey` bits for each address it is sized for. It may answer "seen" for
 * an address it never saw, so that page is skipped. It never answers "new" for one it saw.
 */
export class BloomFilter implements Seen {
  readonly bits: Uint8Array;
  readonly size: number;
  readonly hashes: number;

  constructor(keys: number, bitsPerKey: number) {
    this.size = Math.ceil(keys * bitsPerKey);
    this.bits = new Uint8Array(Math.ceil(this.size / 8));
    // This many probes gives the fewest wrong "seen" answers at the planned fill.
    this.hashes = Math.max(1, Math.round(bitsPerKey * Math.LN2));
  }

  addNew(url: string): boolean {
    const [a, b] = this.probes(url);
    let fresh = false;
    for (let i = 0; i < this.hashes; i++) {
      const bit = (a + i * b) % this.size;
      const byte = Math.floor(bit / 8);
      const mask = 1 << (bit % 8);
      if ((this.bits[byte]! & mask) === 0) {
        fresh = true;
        this.bits[byte]! |= mask;
      }
    }
    return fresh;
  }

  has(url: string): boolean {
    const [a, b] = this.probes(url);
    for (let i = 0; i < this.hashes; i++) {
      const bit = (a + i * b) % this.size;
      if ((this.bits[Math.floor(bit / 8)]! & (1 << (bit % 8))) === 0)
        return false;
    }
    return true;
  }

  get bytes(): number {
    return this.bits.byteLength;
  }

  /** Two independent positions; probe i is a + i·b (Kirsch and Mitzenmacher). */
  private probes(url: string): [number, number] {
    const size = BigInt(this.size);
    return [
      Number(Bun.hash.wyhash(url, 0n) % size),
      1 + Number(Bun.hash.wyhash(url, 1n) % (size - 1n)),
    ];
  }
}

const CHUNK_BITS = 28;
const CHUNK = 2 ** CHUNK_BITS;

/**
 * The exact answer up to a hash: a 64-bit fingerprint of each address in an open-addressing
 * table. Two different addresses share a fingerprint with a chance of about n² / 2⁶⁵, so for a
 * billion addresses the expected number of pages skipped is under one in thirty.
 */
export class FingerprintSet implements Seen {
  private high: Uint32Array[] = [];
  private low: Uint32Array[] = [];
  private readonly mask: number;
  count = 0;

  /** Room for `keys` addresses with the table at most half full. */
  constructor(keys: number) {
    const slots = 2 ** Math.ceil(Math.log2(keys * 2));
    this.mask = slots - 1;
    for (let at = 0; at < slots; at += CHUNK) {
      const length = Math.min(CHUNK, slots - at);
      this.high.push(new Uint32Array(length));
      this.low.push(new Uint32Array(length));
    }
  }

  addNew(url: string): boolean {
    const print = Bun.hash.wyhash(url, 0n);
    return this.addPrint(Number(print >> 32n), Number(print & 0xffffffffn));
  }

  /** Adds a fingerprint given as two 32-bit halves. */
  addPrint(high: number, low: number): boolean {
    // Zero marks an empty slot, so the fingerprint 0 is stored as 1.
    if (high === 0 && low === 0) low = 1;
    // The low half picks the slot; a linear probe walks on from there.
    for (let slot = low & this.mask; ; slot = (slot + 1) & this.mask) {
      const chunk = slot >>> CHUNK_BITS;
      const at = slot & (CHUNK - 1);
      const h = this.high[chunk]![at]!;
      const l = this.low[chunk]![at]!;
      if (h === high && l === low) return false;
      if (h === 0 && l === 0) {
        this.high[chunk]![at] = high;
        this.low[chunk]![at] = low;
        this.count++;
        return true;
      }
    }
  }

  get bytes(): number {
    return (this.mask + 1) * 8;
  }
}
