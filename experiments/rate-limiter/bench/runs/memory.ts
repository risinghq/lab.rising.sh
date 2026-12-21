import type { RedisClient } from "bun";
import { KEYS, type Lab } from "../lab";

const AT_ONCE = 1000;

/** Bytes that Redis holds for one bucket, in the two shapes people use. */
export async function memory(lab: Lab) {
  const key = (n: number) => `limit:{sk_live_${String(n).padStart(12, "0")}}:all`;
  const bytes = async (write: (redis: RedisClient, n: number) => Promise<unknown>) => {
    await lab.clear();
    const before = await used(lab.redis.client);
    for (let n = 0; n < KEYS; n += AT_ONCE)
      await Promise.all(Array.from({ length: AT_ONCE }, (_, i) => write(lab.redis.client, n + i)));
    return Math.round((await used(lab.redis.client) - before) / KEYS);
  };
  const result = {
    buckets: KEYS,
    string: await bytes((redis, n) => redis.send("SET", [key(n), "57.1234 1765690000.1234", "PX", "3600000"])),
    hash: await bytes(async (redis, n) => {
      await redis.send("HSET", [key(n), "tokens", "57.1234", "updated", "1765690000.1234"]);
      await redis.send("PEXPIRE", [key(n), "3600000"]);
    }),
  };
  await lab.clear();
  return result;
}

const used = async (redis: RedisClient) => Number(/used_memory:(\d+)/.exec(await redis.send("INFO", ["memory"]))![1]);
