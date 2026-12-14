import type { RedisClient } from "bun";
import { decisionOf, type Decision, type Limit } from "./bucket";
import type { BucketStore } from "./store";

/**
 * Refills the bucket and takes one token, as `take` in bucket.ts does. Redis
 * runs a script with nothing in between, and the clock is the one of Redis.
 * The value is "TOKENS UPDATED". It expires when the bucket would be full.
 */
const TAKE = `
local capacity, rate = tonumber(ARGV[1]), tonumber(ARGV[2])
local time = redis.call('TIME')
local now = time[1] + time[2] / 1000000
local tokens = capacity
local saved = redis.call('GET', KEYS[1])
if saved then
  local had, updated = saved:match('(%S+) (%S+)')
  tokens = math.min(capacity, had + math.max(0, now - updated) * rate)
end
local allowed = 0
if tokens >= 1 then
  allowed = 1
  tokens = tokens - 1
end
local full = math.max(1, math.ceil((capacity - tokens) / rate * 1000))
redis.call('SET', KEYS[1], string.format('%.4f %.4f', tokens, now), 'PX', full)
return {allowed, string.format('%.4f', tokens)}`;

const HASH = new Bun.CryptoHasher("sha1").update(TAKE).digest("hex");

/** The buckets in Redis, shared by every gateway. */
export class RedisStore implements BucketStore {
  constructor(private redis: RedisClient) {}

  async take(key: string, { capacity, rate }: Limit): Promise<Decision> {
    const rest = ["1", `limit:${key}`, String(capacity), String(rate)];
    const [allowed, tokens]: [number, string] = await this.redis
      .send("EVALSHA", [HASH, ...rest])
      .catch((error: Error) => {
        // A Redis that has just started does not know the script yet.
        if (!error.message.includes("NOSCRIPT")) throw error;
        return this.redis.send("EVAL", [TAKE, ...rest]);
      });
    return decisionOf(allowed === 1, Number(tokens), { capacity, rate });
  }
}
