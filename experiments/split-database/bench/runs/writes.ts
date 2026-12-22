import { PartMap } from "../../src/parts";
import { sendTraffic } from "../clients";
import { makeCompanies } from "../companies";
import type { Lab } from "../lab";
import { COMPANIES, SECONDS, SHARDS } from "../settings";
import { placedBy, targetsOf } from "../targets";

const BASE_TASKS = 100_000;

/** New tasks as fast as the shards take them, on one, two and four shards. */
export async function writes(lab: Lab) {
  const companies = makeCompanies({ count: COMPANIES, tasks: BASE_TASKS, seed: 1 });
  const out: Record<number, object> = {};
  for (const count of SHARDS) {
    const map = PartMap.even(count);
    const cluster = await lab.cluster(count);
    try {
      await cluster.fill(companies, placedBy(map));
      const sent = await sendTraffic(
        lab,
        cluster,
        { perSecond: 0, workers: 8, connections: 8, seconds: SECONDS, mix: { write: 1 }, targets: targetsOf(companies, map), ids: [] },
        count,
      );
      out[count] = { ...sent, sharesCores: cluster.sharesCores };
    } finally {
      await cluster.close();
    }
  }
  return out;
}
