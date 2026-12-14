import { Histogram } from "@lab/bench-kit/histogram";
import { cpuTimeUs, family } from "@lab/bench-kit/usage";
import { Crew } from "../crew";
import type { Lab } from "../lab";
import { rounded, timesOf } from "../processes";
import type { Saved, SaveOrder } from "../saver";

const SECONDS = 10;

/** How many messages a second one Postgres stores and numbers. */
export async function saves(lab: Lab) {
  const result: Record<string, object> = {};
  for (const connections of [8, 32, 128])
    result[`pairs, ${connections} connections`] = await save(lab, connections, "pair");
  result["groups of 500, 32 connections"] = await save(lab, 32, "bigGroup");
  for (const connections of [8, 32])
    result[`one group of 500, ${connections} connections`] = await save(
      lab,
      connections,
      "bigGroup",
      true,
    );
  return result;
}

async function save(
  lab: Lab,
  connections: number,
  kind: SaveOrder["kind"],
  isOneConversation = false,
) {
  // Each process has a whole number of connections on any machine.
  const processes = Math.min(lab.cpus.load.length, 8);
  const crew = await Crew.start<SaveOrder, Saved>(
    new URL("../saver.ts", import.meta.url),
    processes,
    lab.cpus.load,
    { database: lab.addresses.database, connections },
  );
  const before = cpuTimeUs(family(lab.postgres.pid));
  const parts = await crew.ask({ kind, isOneConversation, seconds: SECONDS });
  const cpu = cpuTimeUs(family(lab.postgres.pid)) - before;
  await crew.stop();
  // Connections that still end would count as CPU time in the next reading.
  await Bun.sleep(1000);
  const all = new Histogram();
  for (const { times } of parts) all.merge(new Histogram(times));
  return {
    perSecond: rounded(all.count / SECONDS),
    ms: timesOf(all),
    postgresCpuUs: rounded(cpu / all.count),
  };
}
