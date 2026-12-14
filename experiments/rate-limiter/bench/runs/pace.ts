import { cpuTimeUs } from "@lab/bench-kit/usage";
import { GUARD } from "../../src/guarded-store";
import { runFleet } from "../gateways";
import { FLEET, FREE, KEYS, type Lab } from "../lab";

const RATES = (Bun.env.RATES ?? "10000,25000,50000,75000,100000,125000").split(",").map(Number);
const WARM = 3;
const SECONDS = 10;

/** What a check costs as the traffic grows. The check here never gives up, so each wait is the real one. */
export async function pace(lab: Lab) {
  const rows = [];
  for (const perSecond of RATES) {
    await lab.clear();
    let cpu = 0;
    const { phases, unanswered } = await runFleet(
      {
        url: lab.redis.url,
        fleet: FLEET,
        limit: FREE,
        kinds: [{ name: "key", keys: KEYS, perSecond }],
        guard: null,
        phases: [WARM, WARM + SECONDS],
      },
      lab.gatewayCpus,
      async (startAt) => {
        await Bun.sleep(startAt + WARM * 1000 - Date.now());
        const before = cpuTimeUs([lab.redis.pid]);
        await Bun.sleep(SECONDS * 1000);
        cpu = (cpuTimeUs([lab.redis.pid]) - before) / (SECONDS * 1e6);
      },
    );
    const { latency } = phases[1]!.key!;
    const row = {
      perSecond,
      p50: latency.at(0.5),
      p99: latency.at(0.99),
      p999: latency.at(0.999),
      /** Of a million checks, how many wait longer than the timeout. */
      lateInAMillion: Math.round(latency.above(GUARD.timeout * 1000) * 1e6),
      /** Share of one core. */
      redisCpu: Number(cpu.toFixed(2)),
      unanswered,
    };
    console.log(`  ${JSON.stringify(row)}`);
    rows.push(row);
    if (row.p99 > 1000) break;
  }
  return rows;
}
