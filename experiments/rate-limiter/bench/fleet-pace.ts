import type { RedisServer } from "@lab/bench-kit/redis-server";
import { cpuTimeUs } from "@lab/bench-kit/usage";
import { GUARD } from "../src/guarded-store";
import { runFleet } from "./gateways";
import { FLEET, KEYS, PLAN } from "./lab";

const WARM = 3;
const SECONDS = 10;

/** What a check costs at a fixed rate. The check here never gives up, so each wait is the real one. */
export async function fleetPace(servers: RedisServer[], cpus: number[], perSecond: number, downloads = false) {
  let redisCpu: number[] = [];
  const { phases, unanswered } = await runFleet(
    {
      urls: servers.map(({ url }) => url),
      fleet: FLEET,
      plan: PLAN,
      kinds: [{ name: "key", keys: KEYS, perSecond, downloads }],
      guard: null,
      phases: [WARM, WARM + SECONDS],
    },
    cpus,
    async (startAt) => {
      const used = () => servers.map(({ pid }) => cpuTimeUs([pid]));
      await Bun.sleep(startAt + WARM * 1000 - Date.now());
      const before = used();
      await Bun.sleep(SECONDS * 1000);
      redisCpu = used().map((us, i) => (us - before[i]!) / (SECONDS * 1e6));
    },
  );
  const { latency } = phases[1]!.key!;
  return {
    perSecond,
    p50: latency.at(0.5),
    p99: latency.at(0.99),
    p999: latency.at(0.999),
    /** Of a million checks, how many wait longer than the timeout. */
    lateInAMillion: Math.round(latency.above(GUARD.timeout * 1000) * 1e6),
    /** Share of one core, for the busiest Redis. */
    redisCpu: servers.length ? Number(Math.max(...redisCpu).toFixed(2)) : null,
    unanswered,
  };
}
