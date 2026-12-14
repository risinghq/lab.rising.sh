/** Steps for each doubling, which keeps every value within 2.2%. */
const STEPS = 32;
const DOUBLINGS = 27;

/** Counts latencies in buckets that grow with the value, from 1 µs to about two minutes. */
export class Histogram {
  constructor(
    readonly buckets: number[] = new Array(STEPS * DOUBLINGS).fill(0),
  ) {}

  add(ms: number): void {
    const bucket = Math.floor(Math.log2(Math.max(1, ms * 1000)) * STEPS);
    this.buckets[Math.min(bucket, this.buckets.length - 1)]!++;
  }

  merge({ buckets }: Histogram): void {
    buckets.forEach((count, i) => (this.buckets[i]! += count));
  }

  get count(): number {
    return this.buckets.reduce((total, count) => total + count, 0);
  }

  /** The latency in milliseconds that this share of requests did not exceed. */
  at(share: number): number {
    let left = Math.ceil(this.count * share);
    const bucket = this.buckets.findIndex((count) => (left -= count) <= 0);
    return Number((2 ** ((bucket + 1) / STEPS) / 1000).toPrecision(3));
  }

  /** The share of requests that took longer than this. */
  above(ms: number): number {
    const first = Math.ceil(Math.log2(ms * 1000) * STEPS);
    const late = this.buckets.slice(first).reduce((a, b) => a + b, 0);
    return late / this.count;
  }
}
