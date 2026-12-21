import { take, type BucketState, type Decision, type Limit } from "./bucket";
import type { LimitCache } from "./limits";
import { bucketKey, type BucketStore, type NamedLimit } from "./store";

export interface GatewayOptions {
  store: BucketStore;
  limits: LimitCache;
  /** For each address that calls without a key. */
  withoutKey: Limit;
  now: () => number;
  /** Gateways sharing the load; the fallback enforces limit / gateways. */
  gateways: number;
}

interface Caller {
  id: string;
  limits: NamedLimit[];
}

interface Answer {
  limit: NamedLimit;
  decision: Decision;
}

/**
 * The limiter as one gateway runs it. A refusal is remembered in memory until
 * its retry time, so a runaway key costs no store call while it is refused. It
 * is remembered for the limit that refused: a key with no downloads left still
 * makes its other requests. When the store is unreachable it fails open to
 * local buckets holding this gateway's share of the limits.
 */
export class Gateway {
  private refusedUntil = new Map<string, number>();
  private fallback = new Map<string, BucketState>();

  constructor(private options: GatewayOptions) {}

  async handle(request: Request): Promise<Response> {
    const caller = this.callerOf(request);
    if (!caller) return Response.json({ error: "unknown API key" }, { status: 401 });

    const answers = await this.decide(caller);
    const headers = rateLimitHeaders(caller.limits, answers);
    const refused = answers.filter(({ decision }) => !decision.allowed);
    if (!refused.length) return new Response("ok", { headers });

    const last = refused.reduce((a, b) => (b.decision.retryAfter > a.decision.retryAfter ? b : a));
    const retryAfter = Math.ceil(last.decision.retryAfter);
    headers.set("retry-after", String(retryAfter));
    return Response.json({ error: "rate limit exceeded", limit: last.limit.name, retryAfter }, { status: 429, headers });
  }

  private callerOf(request: Request): Caller | undefined {
    const authorization = request.headers.get("authorization");
    if (authorization === null) {
      const address = addressOf(request);
      return address ? { id: address, limits: [{ name: "address", ...this.options.withoutKey }] } : undefined;
    }
    const key = /^Bearer (\S+)$/.exec(authorization)?.[1];
    const plan = key ? this.options.limits.get(key) : undefined;
    if (!key || !plan) return undefined;
    const limits = [{ name: "all", ...plan.all }];
    if (new URL(request.url).pathname.startsWith("/v1/history")) limits.push({ name: "history", ...plan.history });
    return { id: key, limits };
  }

  private async decide({ id, limits }: Caller): Promise<Answer[]> {
    const now = this.options.now();
    const remembered = limits.flatMap((limit) => {
      const until = this.refusedUntil.get(bucketKey(id, limit));
      if (until === undefined || now >= until) return [];
      const decision = { allowed: false, remaining: 0, retryAfter: until - now, reset: limit.capacity / limit.rate };
      return [{ limit, decision }];
    });
    if (remembered.length) return remembered;

    const decisions = await this.options.store.take(id, limits).catch(() => this.takeLocally(id, limits, now));
    return limits.map((limit, i) => {
      const decision = decisions[i]!;
      if (decision.allowed) this.refusedUntil.delete(bucketKey(id, limit));
      else this.refusedUntil.set(bucketKey(id, limit), now + decision.retryAfter);
      return { limit, decision };
    });
  }

  private takeLocally(id: string, limits: NamedLimit[], now: number): Decision[] {
    const { gateways } = this.options;
    const results = take(
      limits.map((limit) => ({
        state: this.fallback.get(bucketKey(id, limit)),
        limit: { capacity: Math.max(1, limit.capacity / gateways), rate: limit.rate / gateways },
      })),
      now,
    );
    return results.map(({ state, decision }, i) => {
      this.fallback.set(bucketKey(id, limits[i]!), state);
      return decision;
    });
  }
}

/** Our load balancer adds the last address. The caller can write the ones before it. */
function addressOf(request: Request): string | undefined {
  return request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || undefined;
}

/** The RateLimit fields of draft-ietf-httpapi-ratelimit-headers-12, sent on every response. */
function rateLimitHeaders(limits: NamedLimit[], answers: Answer[]): Headers {
  return new Headers({
    "ratelimit-policy": limits
      .map(({ name, capacity, rate }) => `"${name}";q=${capacity};w=${Math.round(capacity / rate)}`)
      .join(", "),
    ratelimit: answers
      .map(({ limit, decision }) => `"${limit.name}";a=${decision.remaining};w=${Math.ceil(decision.reset)}`)
      .join(", "),
  });
}
