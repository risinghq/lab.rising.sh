import { BitReader, BitWriter } from "./bits";

/**
 * One series' points packed the way Facebook's Gorilla packs them: each time as the change in
 * the gap since the last point, and each value as the bits that differ from the last value.
 * Times are whole seconds.
 */
export class Chunk {
  private readonly writer = new BitWriter();
  private count = 0;
  private time = 0;
  private gap = 0;
  /** The last value's 64 bits, as two halves. */
  private hi = 0;
  private lo = 0;
  private leading = -1;
  private trailing = 0;

  append(time: number, value: number): void {
    scratch.setFloat64(0, value);
    const hi = scratch.getUint32(0);
    const lo = scratch.getUint32(4);
    if (this.count === 0) {
      this.writer.write(time, 32);
      this.writer.writeRange(hi, lo, 63, 0);
    } else {
      this.writeTime(time - this.time - this.gap);
      this.gap = time - this.time;
      this.writeValue((hi ^ this.hi) >>> 0, (lo ^ this.lo) >>> 0);
    }
    this.time = time;
    this.hi = hi;
    this.lo = lo;
    this.count++;
  }

  get points(): number {
    return this.count;
  }

  get bytes(): number {
    return Math.ceil(this.writer.bitLength / 8);
  }

  finish(): Packed {
    return { bytes: this.writer.finish(), points: this.count };
  }

  private writeTime(change: number): void {
    const w = this.writer;
    if (change === 0) w.write(0, 1);
    else if (change >= -63 && change <= 64) w.write(0b10, 2), w.write(change + 63, 7);
    else if (change >= -255 && change <= 256) w.write(0b110, 3), w.write(change + 255, 9);
    else if (change >= -2047 && change <= 2048) w.write(0b1110, 4), w.write(change + 2047, 12);
    else w.write(0b1111, 4), w.write(change >>> 0, 32);
  }

  /** Writes the bits in which the value differs from the last one. */
  private writeValue(hi: number, lo: number): void {
    const w = this.writer;
    if (hi === 0 && lo === 0) return w.write(0, 1);
    w.write(1, 1);
    // Five bits hold the count of leading zeros, so it stops at 31.
    const leading = Math.min(31, hi ? Math.clz32(hi) : 32 + Math.clz32(lo));
    const trailing = lo ? trailingZeros(lo) : 32 + trailingZeros(hi);
    if (this.leading >= 0 && leading >= this.leading && trailing >= this.trailing) {
      w.write(0, 1);
      return w.writeRange(hi, lo, 63 - this.leading, this.trailing);
    }
    w.write(1, 1);
    w.write(leading, 5);
    w.write(64 - leading - trailing - 1, 6);
    w.writeRange(hi, lo, 63 - leading, trailing);
    this.leading = leading;
    this.trailing = trailing;
  }
}

export interface Packed {
  bytes: Uint8Array;
  points: number;
}

/** Reads the points back, calling `each` with every time and value in order. */
export function unpack({ bytes, points }: Packed, each: (time: number, value: number) => void): void {
  if (points === 0) return;
  const r = new BitReader(bytes);
  const view = new DataView(new ArrayBuffer(8));
  let time = r.read(32);
  view.setUint32(0, r.read(32));
  view.setUint32(4, r.read(32));
  each(time, view.getFloat64(0));
  let gap = 0;
  let leading = 0;
  let trailing = 0;
  for (let i = 1; i < points; i++) {
    gap += readTimeChange(r);
    time += gap;
    if (r.bit()) {
      if (r.bit()) {
        leading = r.read(5);
        trailing = 64 - leading - (r.read(6) + 1);
      }
      let hi = 0;
      let lo = 0;
      for (let bit = 63 - leading; bit >= trailing; bit--) {
        if (!r.bit()) continue;
        if (bit >= 32) hi |= 1 << (bit - 32);
        else lo |= 1 << bit;
      }
      view.setUint32(0, (view.getUint32(0) ^ hi) >>> 0);
      view.setUint32(4, (view.getUint32(4) ^ lo) >>> 0);
    }
    each(time, view.getFloat64(0));
  }
}

function readTimeChange(r: BitReader): number {
  if (!r.bit()) return 0;
  if (!r.bit()) return r.read(7) - 63;
  if (!r.bit()) return r.read(9) - 255;
  if (!r.bit()) return r.read(12) - 2047;
  return r.read(32) | 0;
}

const scratch = new DataView(new ArrayBuffer(8));

const trailingZeros =(n: number) => 31 - Math.clz32(n & -n);
