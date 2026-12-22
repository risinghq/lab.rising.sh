import { PartMap } from "../../src/parts";
import { sendTraffic } from "../clients";
import { makeCompanies } from "../companies";
import type { Lab } from "../lab";
import { COMPANIES, SECONDS, SHARDS, TASKS } from "../settings";
import { placedBy, targetsOf } from "../targets";

/** The share of one shard's capacity that the fixed rate asks for. */
const LOAD = 0.3;

/**
 * A task found by an id that names no shard is asked of every shard.
 * How many such asks each layout answers, and how long they take at a rate every layout can answer.
 */
export async function scatter(lab: Lab) {
  const companies = makeCompanies({ count: COMPANIES, tasks: TASKS, seed: 2 });
  const out: Record<number, object> = {};
  let rate = 0;
  for (const count of SHARDS) {
    const map = PartMap.even(count);
    const cluster = await lab.cluster(count);
    try {
      await cluster.fill(companies, placedBy(map));
      const traffic = {
        workers: 8,
        connections: 8,
        seconds: SECONDS,
        targets: targetsOf(companies, map),
        ids: await cluster.sampleIds(4000),
      };
      const known = await sendTraffic(lab, cluster, { ...traffic, perSecond: 0, mix: { idKnown: 1 } }, count);
      const asked = await sendTraffic(lab, cluster, { ...traffic, perSecond: 0, mix: { idAsked: 1 } }, count);
      rate ||= Math.round(known.by["any/idKnown"]!.perSecond * LOAD);
      const fixed = await sendTraffic(
        lab,
        cluster,
        { ...traffic, perSecond: rate, mix: { idKnown: 1, idAsked: 1, read: 1 } },
        count,
      );
      out[count] = { capacity: { idKnown: known, idAsked: asked }, atRate: { perSecond: rate, ...fixed }, sharesCores: cluster.sharesCores };
    } finally {
      await cluster.close();
    }
  }
  return out;
}
