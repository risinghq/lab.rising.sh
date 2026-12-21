export interface Limit {
  /** Requests a caller may send at once. */
  capacity: number;
  /** Tokens added per second: the sustained rate the plan allows. */
  rate: number;
}

export interface BucketState {
  tokens: number;
  /** Seconds, on the store's clock. */
  updated: number;
}

/** What one limit says about a request. The request passes when every limit allows it. */
export interface Decision {
  allowed: boolean;
  remaining: number;
  /** Seconds until the next token, 0 when this limit has one now. */
  retryAfter: number;
  /** Seconds until the bucket is full again. */
  reset: number;
}

/**
 * Refills each bucket for the time elapsed since it was last touched, then
 * takes a token from every bucket, or from none when one of them is empty. The
 * limits are passed on every call, so a changed limit applies to the stored
 * bucket with no reset; a lowered capacity clamps the tokens already saved.
 */
export function take(
  buckets: { state: BucketState | undefined; limit: Limit }[],
  now: number,
): { state: BucketState; decision: Decision }[] {
  const refilled = buckets.map(({ state, limit }) => ({ limit, tokens: refill(state, limit, now) }));
  const taken = refilled.every(({ tokens }) => tokens >= 1) ? 1 : 0;
  return refilled.map(({ limit, tokens }) => ({
    state: { tokens: tokens - taken, updated: now },
    decision: decisionOf(tokens >= 1, tokens - taken, limit),
  }));
}

function refill(state: BucketState | undefined, limit: Limit, now: number): number {
  if (!state) return limit.capacity;
  return Math.min(limit.capacity, state.tokens + Math.max(0, now - state.updated) * limit.rate);
}

/** What the caller is told, from the tokens left in the bucket after this request. */
export function decisionOf(allowed: boolean, left: number, limit: Limit): Decision {
  return {
    allowed,
    remaining: Math.floor(left),
    retryAfter: allowed ? 0 : (1 - left) / limit.rate,
    reset: (limit.capacity - left) / limit.rate,
  };
}
