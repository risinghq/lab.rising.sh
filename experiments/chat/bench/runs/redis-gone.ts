import type { Lab } from "../lab";
import { cpuOf, Fleet, ORDINARY, Phones, rounded, said } from "../processes";

const GONE_SECONDS = 15;

/** Redis is away for a while and comes back empty. */
export async function redisGone(lab: Lab) {
  const result: Record<string, object> = {};
  for (const withoutRedisMs of [0, 3000]) {
    const fleet = await Fleet.start(lab, { withoutRedisMs });
    const phones = await Phones.open(lab);
    await phones.connect();
    await phones.start({ ...ORDINARY, seconds: GONE_SECONDS + 15 });
    await Bun.sleep(ORDINARY.warmSeconds * 1000);
    await lab.redis.crash();
    const before = cpuOf(lab, fleet);
    await Bun.sleep(GONE_SECONDS * 1000);
    const after = cpuOf(lab, fleet);
    await lab.redis.run();
    await phones.result();
    await Bun.sleep(5000);
    const cores = (part: "servers" | "postgres") =>
      rounded((after[part] - before[part]) / GONE_SECONDS / 1e6);
    result[withoutRedisMs ? `tells the newest every ${withoutRedisMs} ms` : "waits for Redis"] = {
      ...said(await phones.result()),
      coresWhileGone: { servers: cores("servers"), postgres: cores("postgres") },
      ...(await phones.check()),
    };
    await phones.close();
    await fleet.stop();
  }
  return result;
}
