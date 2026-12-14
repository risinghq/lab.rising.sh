import type { Limit } from "./bucket";

export interface LimitRecords {
  plans: Map<string, Limit>;
  planOf: Pick<Map<string, string>, "get">;
  /** Overrides support sets for one key. */
  overrides: Map<string, Limit>;
}

/**
 * The effective limit per key, cached in the gateway. `invalidate` is what a
 * gateway runs when support's change arrives on the pub/sub channel; the TTL
 * bounds staleness when that message is missed.
 */
export class LimitCache {
  private cached = new Map<string, { limit: Limit; expires: number }>();

  constructor(
    private records: LimitRecords,
    private now: () => number,
    private ttl = 60,
  ) {}

  get(key: string): Limit | undefined {
    const hit = this.cached.get(key);
    if (hit && hit.expires > this.now()) return hit.limit;
    const limit = this.lookup(key);
    if (limit) this.cached.set(key, { limit, expires: this.now() + this.ttl });
    return limit;
  }

  invalidate(key: string): void {
    this.cached.delete(key);
  }

  /** For a gateway that lost its connection and may have missed a message. */
  clear(): void {
    this.cached.clear();
  }

  private lookup(key: string): Limit | undefined {
    const override = this.records.overrides.get(key);
    if (override) return override;
    const plan = this.records.planOf.get(key);
    return plan ? this.records.plans.get(plan) : undefined;
  }
}
