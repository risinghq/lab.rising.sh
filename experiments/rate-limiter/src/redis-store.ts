import type { RedisClient } from "bun";
import { decisionOf, type Decision } from "./bucket";
import { bucketKey, type BucketStore, type NamedLimit } from "./store";

/**
 * Refills the buckets and takes a token from all or none, as `take` in
 * bucket.ts does. Redis runs a script with nothing in between, and the clock is
 * the one of Redis. A value is "TOKENS UPDATED". It expires when the bucket
 * would be full. The answer has two items for each bucket: whether it had a
 * token, and what it holds now.
 */
const TAKE = `
local time = redis.call('TIME')
local now = time[1] + time[2] / 1000000
local buckets, taken = {}, 1
for i, key in ipairs(KEYS) do
  local capacity, rate = tonumber(ARGV[2 * i - 1]), tonumber(ARGV[2 * i])
  local tokens = capacity
  local saved = redis.call('GET', key)
  if saved then
    local had, updated = saved:match('(%S+) (%S+)')
    tokens = math.min(capacity, had + math.max(0, now - updated) * rate)
  end
  if tokens < 1 then taken = 0 end
  buckets[i] = {capacity, rate, tokens}
end
local answer = {}
for i, key in ipairs(KEYS) do
  local capacity, rate, tokens = unpack(buckets[i])
  local left = tokens - taken
  local full = math.max(1, math.ceil((capacity - left) / rate * 1000))
  redis.call('SET', key, string.format('%.4f %.4f', left, now), 'PX', full)
  answer[2 * i - 1] = tokens >= 1 and 1 or 0
  answer[2 * i] = string.format('%.4f', left)
end
return answer`;

const HASH = new Bun.CryptoHasher("sha1").update(TAKE).digest("hex");

/** The buckets in Redis, shared by every gateway. */
export class RedisStore implements BucketStore {
  constructor(private redis: RedisClient) {}

  async take(caller: string, limits: NamedLimit[]): Promise<Decision[]> {
    const rest = [
      String(limits.length),
      ...limits.map((limit) => bucketKey(caller, limit)),
      ...limits.flatMap(({ capacity, rate }) => [String(capacity), String(rate)]),
    ];
    const answer: (number | string)[] = await this.redis.send("EVALSHA", [HASH, ...rest]).catch((error: Error) => {
      // A Redis that has just started does not know the script yet.
      if (!error.message.includes("NOSCRIPT")) throw error;
      return this.redis.send("EVAL", [TAKE, ...rest]);
    });
    return limits.map((limit, i) => decisionOf(answer[2 * i] === 1, Number(answer[2 * i + 1]), limit));
  }
}
