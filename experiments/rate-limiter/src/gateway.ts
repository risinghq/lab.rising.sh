import { take, type BucketState, type Decision, type Limit } from "./bucket";
import type { LimitCache } from "./limits";
import type { BucketStore } from "./store";

export interface GatewayOptions {
  store: BucketStore;
  limits: LimitCache;
  now: () => number;
  /** Gateways sharing the load; the fallback enforces limit / gateways. */
  gateways: number;
}

/**
 * The limiter as one gateway runs it. A refusal is remembered in memory until
 * its retry time, so a runaway key costs no store call while it is refused.
 * When the store is unreachable it fails open to a local bucket holding this
 * gateway's share of the limit.
 */
export class Gateway {
  private refusedUntil = new Map<string, number>();
  private fallback = new Map<string, BucketState>();

  constructor(private options: GatewayOptions) {}

  async handle(request: Request): Promise<Response> {
    const key = apiKey(request);
    const limit = key ? this.options.limits.get(key) : undefined;
    if (!key || !limit) return Response.json({ error: "unknown API key" }, { status: 401 });

    const decision = await this.decide(key, limit);
    const headers = rateLimitHeaders(limit, decision);
    if (decision.allowed) return new Response("ok", { headers });

    const retryAfter = Math.ceil(decision.retryAfter);
    headers.set("retry-after", String(retryAfter));
    return Response.json(
      { error: "rate limit exceeded", limit: limit.rate, retryAfter },
      { status: 429, headers },
    );
  }

  private async decide(key: string, limit: Limit): Promise<Decision> {
    const now = this.options.now();
    const until = this.refusedUntil.get(key);
    if (until !== undefined && now < until) {
      return { allowed: false, remaining: 0, retryAfter: until - now, reset: limit.capacity / limit.rate };
    }

    let decision: Decision;
    try {
      decision = await this.options.store.take(key, limit);
    } catch {
      decision = this.takeLocally(key, limit, now);
    }
    if (decision.allowed) this.refusedUntil.delete(key);
    else this.refusedUntil.set(key, now + decision.retryAfter);
    return decision;
  }

  private takeLocally(key: string, limit: Limit, now: number): Decision {
    const share = {
      capacity: Math.max(1, limit.capacity / this.options.gateways),
      rate: limit.rate / this.options.gateways,
    };
    const result = take(this.fallback.get(key), share, now);
    this.fallback.set(key, result.state);
    return result.decision;
  }
}

function apiKey(request: Request): string | undefined {
  const match = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "");
  return match?.[1];
}

/** The RateLimit fields of draft-ietf-httpapi-ratelimit-headers-12, sent on every response. */
function rateLimitHeaders(limit: Limit, decision: Decision): Headers {
  const window = Math.round(limit.capacity / limit.rate);
  return new Headers({
    "ratelimit-policy": `"key";q=${limit.capacity};w=${window}`,
    ratelimit: `"key";a=${decision.remaining};w=${Math.ceil(decision.reset)}`,
  });
}
