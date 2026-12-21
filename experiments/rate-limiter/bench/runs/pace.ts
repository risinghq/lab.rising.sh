import { fleetPace } from "../fleet-pace";
import type { Lab } from "../lab";

const RATES = (Bun.env.RATES ?? "10000,25000,50000,75000,100000,125000").split(",").map(Number);

/** What a check costs as the traffic grows. */
export async function pace(lab: Lab) {
  const rows = [];
  for (const perSecond of RATES) {
    await lab.clear();
    const row = await fleetPace([lab.redis], lab.gatewayCpus, perSecond);
    console.log(`  ${JSON.stringify(row)}`);
    rows.push(row);
    if (row.p99 > 1000) break;
  }
  return rows;
}
