import type { Limit } from "./bucket";

export interface Plan {
  /** Every request with the key. */
  all: Limit;
  /** Downloads of the history, which cost far more than other requests. */
  history: Limit;
}

export interface LimitRecords {
  plans: Map<string, Plan>;
  planOf: Pick<Map<string, string>, "get">;
  /** What support changed for one key. The rest comes from its plan. */
  overrides: Map<string, Partial<Plan>>;
}

/**
 * The effective limits per key, cached in the gateway. `invalidate` is what a
 * gateway runs when support's change arrives on the pub/sub channel; the TTL
 * bounds staleness when that message is missed.
 */
export class LimitCache {
  private cached = new Map<string, { plan: Plan; expires: number }>();

  constructor(
    private records: LimitRecords,
    private now: () => number,
    private ttl = 60,
  ) {}

  get(key: string): Plan | undefined {
    const hit = this.cached.get(key);
    if (hit && hit.expires > this.now()) return hit.plan;
    const plan = this.lookup(key);
    if (plan) this.cached.set(key, { plan, expires: this.now() + this.ttl });
    return plan;
  }

  invalidate(key: string): void {
    this.cached.delete(key);
  }

  /** For a gateway that lost its connection and may have missed a message. */
  clear(): void {
    this.cached.clear();
  }

  private lookup(key: string): Plan | undefined {
    const name = this.records.planOf.get(key);
    const plan = name ? this.records.plans.get(name) : undefined;
    return plan && { ...plan, ...this.records.overrides.get(key) };
  }
}
