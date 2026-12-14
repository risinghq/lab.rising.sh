import { take, type BucketState, type Decision, type Limit } from "./bucket";

/**
 * The shared bucket store. In production this is a Redis cluster running
 * `take` as one Lua script, so the read, refill and write are atomic and use
 * the store's clock rather than each gateway's.
 */
export interface BucketStore {
  take(key: string, limit: Limit): Promise<Decision>;
}

/**
 * An in-process store with the same contract, and counters to measure.
 *
 * A bucket expires when it would be full again: a full bucket and a missing
 * one give the same decision, so only keys active within one refill period
 * hold state. The Redis script does the same with PEXPIRE.
 */
export class MemoryStore implements BucketStore {
  calls = 0;
  down = false;
  private buckets = new Map<string, { state: BucketState; expires: number }>();

  constructor(private now: () => number) {}

  async take(key: string, limit: Limit): Promise<Decision> {
    this.calls++;
    if (this.down) throw new Error("store unreachable");
    const now = this.now();
    const stored = this.buckets.get(key);
    const live = stored && stored.expires > now ? stored.state : undefined;
    const result = take(live, limit, now);
    this.buckets.set(key, { state: result.state, expires: now + result.decision.reset });
    return result.decision;
  }

  /** Buckets still holding state at the store's current time. */
  get size(): number {
    const now = this.now();
    let live = 0;
    for (const bucket of this.buckets.values()) if (bucket.expires > now) live++;
    return live;
  }
}
