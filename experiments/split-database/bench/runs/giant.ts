import { partOf, PartMap } from "../../src/parts";
import { sendTraffic } from "../clients";
import { type Company, makeCompanies } from "../companies";
import type { Lab } from "../lab";
import { COMPANIES, SECONDS, TASKS } from "../settings";
import { placedBy, targetsOf } from "../targets";

const SHARDS = 4;
const GIANT = 0.3;
/** The share of the split layout's capacity that every layout is asked for. */
const LOAD = 0.6;
const MIX = { read: 0.8, write: 0.2 };

/** One company with 30% of all tasks, on four shards, placed three ways. */
export async function giant(lab: Lab) {
  const even = PartMap.even(SHARDS);
  const giantPart = partOf(1);
  const giantShard = even.shardOf(giantPart);
  const layouts = {
    even: { map: even, split: false },
    ownShard: { map: even.withOwnShard([giantPart], giantShard), split: false },
    splitByProject: { map: even, split: true },
  };
  const groupOf = (map: PartMap) => (company: Company) =>
    company.id === 1 ? "giant" : map.shardOf(company.partOf(0)) === giantShard ? "beside" : "elsewhere";

  const run = async ({ map, split }: (typeof layouts)[keyof typeof layouts], perSecond: number) => {
    const companies = makeCompanies({ count: COMPANIES, tasks: TASKS, seed: 4, giant: GIANT, splitGiant: split });
    const cluster = await lab.cluster(SHARDS);
    try {
      await cluster.fill(companies, placedBy(map));
      const sent = await sendTraffic(
        lab,
        cluster,
        { perSecond, workers: 8, connections: 8, seconds: SECONDS, mix: MIX, targets: targetsOf(companies, map, groupOf(map)), ids: [] },
        5,
      );
      return { ...sent, sharesCores: cluster.sharesCores };
    } finally {
      await cluster.close();
    }
  };

  const capacity = await run(layouts.splitByProject, 0);
  const done = Object.values(capacity.by).reduce((sum, { perSecond }) => sum + perSecond, 0);
  const perSecond = Math.round(done * LOAD);
  const out: Record<string, object> = {};
  for (const [name, layout] of Object.entries(layouts)) out[name] = await run(layout, perSecond);
  return { giantShard, capacity: { perSecond: done, ...capacity }, perSecond, layouts: out };
}
