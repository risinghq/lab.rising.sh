import type { RedisClient } from "bun";

export interface Allowance {
  /** Queues with the same key share the calls. */
  key: string;
  perSecond: number;
  /** Calls that may go at once after a quiet moment. */
  holds: number;
  /** Calls that this queue must leave for the others. */
  leaves: number;
}

/** Takes as many calls as it may. One script, so nothing comes between the reading and the writing. */
const TAKE = `
local rate, holds, leaves, wanted = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3]), tonumber(ARGV[4])
local time = redis.call('TIME')
local now = time[1] + time[2] / 1000000
local calls = holds
local saved = redis.call('GET', KEYS[1])
if saved then
  local had, updated = saved:match('(%S+) (%S+)')
  calls = math.min(holds, had + math.max(0, now - updated) * rate)
end
local given = math.max(0, math.min(wanted, math.floor(calls - leaves)))
redis.call('SET', KEYS[1], string.format('%.4f %.6f', calls - given, now), 'PX', 60000)
return given`;

const HASH = new Bun.CryptoHasher("sha1").update(TAKE).digest("hex");

/** The provider's limit, shared by every worker. */
export class Allowances {
  constructor(private readonly redis: RedisClient) {}

  take({ key, perSecond, holds, leaves }: Allowance, wanted: number): Promise<number> {
    const rest = ["1", `allowance:${key}`, String(perSecond), String(holds), String(leaves), String(wanted)];
    return this.redis.send("EVALSHA", [HASH, ...rest]).catch((error: Error) => {
      if (!error.message.includes("NOSCRIPT")) throw error;
      return this.redis.send("EVAL", [TAKE, ...rest]);
    });
  }
}
