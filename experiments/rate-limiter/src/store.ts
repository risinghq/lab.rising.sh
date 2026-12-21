import { take, type BucketState, type Decision, type Limit } from "./bucket";

export interface NamedLimit extends Limit {
  /** Tells apart the limits of one caller. */
  name: string;
}

/** Where the gateways share their buckets. `RedisStore` is the real one. */
export interface BucketStore {
  /**
   * Takes a token from every limit of this caller, or from none of them. There
   * is one decision for each limit, in the same order.
   */
  take(caller: string, limits: NamedLimit[]): Promise<Decision[]>;
}

/** The braces make a Redis Cluster keep all the buckets of a caller on one server. */
export const bucketKey = (caller: string, { name }: NamedLimit) => `limit:{${caller}}:${name}`;

/**
 * An in-process store with the same contract, and counters to measure.
 *
 * A bucket expires when it would be full again: a full bucket and a missing
 * one give the same decision, so only callers active within one refill period
 * hold state.
 */
export class MemoryStore implements BucketStore {
  calls = 0;
  down = false;
  private buckets = new Map<string, { state: BucketState; expires: number }>();

  constructor(private now: () => number) {}

  async take(caller: string, limits: NamedLimit[]): Promise<Decision[]> {
    this.calls++;
    if (this.down) throw new Error("store unreachable");
    const now = this.now();
    const keys = limits.map((limit) => bucketKey(caller, limit));
    const results = take(
      limits.map((limit, i) => ({ limit, state: this.live(keys[i]!, now) })),
      now,
    );
    return results.map(({ state, decision }, i) => {
      this.buckets.set(keys[i]!, { state, expires: now + decision.reset });
      return decision;
    });
  }

  /** Buckets still holding state at the store's current time. */
  get size(): number {
    const now = this.now();
    let live = 0;
    for (const bucket of this.buckets.values()) if (bucket.expires > now) live++;
    return live;
  }

  private live(key: string, now: number): BucketState | undefined {
    const stored = this.buckets.get(key);
    return stored && stored.expires > now ? stored.state : undefined;
  }
}
