export interface Limit {
  /** Requests a key may send at once. */
  capacity: number;
  /** Tokens added per second: the sustained rate the plan allows. */
  rate: number;
}

export interface BucketState {
  tokens: number;
  /** Seconds, on the store's clock. */
  updated: number;
}

export interface Decision {
  allowed: boolean;
  remaining: number;
  /** Seconds until the next token, 0 when one is available now. */
  retryAfter: number;
  /** Seconds until the bucket is full again. */
  reset: number;
}

/**
 * Refills the bucket for the time elapsed since it was last touched, then
 * takes one token if there is one. The limit is passed on every call, so a
 * changed limit applies to the stored bucket with no reset; a lowered
 * capacity clamps the tokens already saved.
 */
export function take(
  state: BucketState | undefined,
  limit: Limit,
  now: number,
): { state: BucketState; decision: Decision } {
  const elapsed = state ? Math.max(0, now - state.updated) : 0;
  const refilled = state ? state.tokens + elapsed * limit.rate : limit.capacity;
  const tokens = Math.min(limit.capacity, refilled);
  const allowed = tokens >= 1;
  const left = allowed ? tokens - 1 : tokens;
  return {
    state: { tokens: left, updated: now },
    decision: decisionOf(allowed, left, limit),
  };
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
