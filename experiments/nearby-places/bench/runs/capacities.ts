import { type Capacity, capacity } from "@lab/bench-kit/capacity";
import type { Servers } from "@lab/bench-kit/servers";
import type { Lab } from "../lab";
import { probe, type ProbeResult } from "../probe";

/** The most searches a second that each design answers. */
export async function capacities(lab: Lab) {
  const designs: Record<string, () => Promise<Servers>> = {
    index: () => lab.startIndex("real", "nearest"),
    indexGrown: () => lab.startIndex("grown", "nearest"),
    everyCellGrown: () => lab.startIndex("grown", "all"),
    postgisSorted: () => lab.startPostgis("sorted"),
    postgisIndexOrder: () => lab.startPostgis("index-order"),
  };
  const results: Record<string, Capacity<ProbeResult>> = {};
  for (const [name, start] of Object.entries(designs)) {
    console.log(`  ${name}`);
    results[name] = await capacity((perSecond) => probe(lab, start, perSecond));
  }
  return results;
}
