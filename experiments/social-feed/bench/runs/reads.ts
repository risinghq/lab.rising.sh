import { FAMOUS, type Lab, PEOPLE } from "../lab";
import { cpuOf, openLoad, rounded, startServers } from "../processes";
import type { Visits } from "../loader";

const SECONDS = 10;

/** The same first page, from the prepared lists and gathered from Postgres. */
export async function reads(lab: Lab) {
  await lab.clear();
  const buildSeconds = await lab.buildLists();
  // A Postgres process that ends takes its CPU time out of the sum.
  await Bun.sleep(1000);
  const result: Record<string, Record<number, object>> = {};
  for (const way of ["feed", "gather"] as const) {
    result[way] = {};
    for (const perSecond of [2500, 5000, 10_000, 15_000])
      result[way][perSecond] = await visits(lab, perSecond, { way, from: FAMOUS + 1, to: PEOPLE });
  }
  return { buildsPerSecond: Math.round((PEOPLE - FAMOUS) / buildSeconds), ...result };
}

/** How fast the pages arrive, and the CPU time that each part spends on one. */
export async function visits(lab: Lab, perSecond: number, traffic: Visits) {
  const servers = await startServers(lab);
  const load = await openLoad(lab, { perSecond, seconds: SECONDS, traffic });
  const before = cpuOf(lab, servers);
  const { statuses, latency } = await load.run().result;
  const after = cpuOf(lab, servers);
  await load.close();
  await servers.stop();
  const pages = Object.values(statuses).reduce((a, b) => a + b, 0);
  // The servers also answer during the warm-up.
  const all = pages * ((SECONDS + 2) / SECONDS);
  return {
    answered: rounded((statuses["200"] ?? 0) / (perSecond * SECONDS)),
    p50Ms: latency.at(0.5),
    p99Ms: latency.at(0.99),
    cpuUs: {
      servers: rounded((after.servers - before.servers) / all),
      redis: rounded((after.redis - before.redis) / all),
      postgres: rounded((after.postgres - before.postgres) / all),
    },
  };
}
