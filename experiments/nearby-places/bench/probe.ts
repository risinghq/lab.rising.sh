import { Load, type LoadResult } from "@lab/bench-kit/load";
import type { Servers } from "@lab/bench-kit/servers";
import { cpuTimeUs, family } from "@lab/bench-kit/usage";
import type { Lab } from "./lab";
import type { Traffic } from "./loader";
import { PORT } from "./server-address";

const LOADER = new URL("./loader.ts", import.meta.url);
const CONNECTIONS = 1000;
const WARM_SECONDS = 3;

export interface ProbeResult {
  perSecond: number;
  passed: boolean;
  statuses: Record<string, number>;
  latencyMs: { p50: number; p95: number; p99: number; max: number };
  /** How late the load itself ran. A large value means that the load was the limit. */
  loadLagP99Ms: number;
  /** CPU time for one request, in microseconds. */
  cpuUs: { app: number; postgres: number };
  coresUsed: { app: number; postgres: number };
}

/** Starts a server, sends it one steady load, and reports what it did. */
export async function probe(
  lab: Lab,
  start: () => Promise<Servers>,
  perSecond: number,
): Promise<ProbeResult> {
  const server = await start();
  try {
    return await sendSearches(lab, server, { perSecond, seconds: 10 });
  } finally {
    await server.stop();
  }
}

/** Sends searches to a running server. */
export async function sendSearches(
  lab: Lab,
  server: Servers,
  {
    perSecond,
    seconds,
    meanwhile,
  }: {
    perSecond: number;
    seconds: number;
    /** Runs while the load does, from the moment it is counted. */
    meanwhile?: () => Promise<void>;
  },
): Promise<ProbeResult> {
  const load = await Load.open<Traffic>({
    loader: LOADER,
    cpus: lab.cpus.load,
    port: PORT,
    connections: CONNECTIONS,
    perSecond,
    warmSeconds: WARM_SECONDS,
    seconds,
    traffic: { queries: lab.queriesFile },
  });
  try {
    const { startAt, result } = load.run();
    const countedFrom = startAt + WARM_SECONDS * 1000;
    const [used] = await Promise.all([
      cpuUsed(lab, server, countedFrom, seconds),
      Bun.sleep(countedFrom - Date.now()).then(meanwhile),
    ]);
    return report(await result, perSecond, seconds, used);
  } finally {
    await load.close();
  }
}

interface Used {
  app: number;
  postgres: number;
}

function report(
  { statuses, latency, lag }: LoadResult,
  perSecond: number,
  seconds: number,
  used: Used,
): ProbeResult {
  const latencyMs = {
    p50: latency.at(0.5),
    p95: latency.at(0.95),
    p99: latency.at(0.99),
    max: latency.at(1),
  };
  const each = (change: (us: number) => number): Used => ({
    app: change(used.app),
    postgres: change(used.postgres),
  });
  return {
    perSecond,
    passed: latencyMs.p99 < 200 && (statuses[200] ?? 0) > 0.99 * latency.count,
    statuses,
    latencyMs,
    loadLagP99Ms: lag.at(0.99),
    cpuUs: each((us) => Math.round(us / (perSecond * seconds))),
    coresUsed: each((us) => Number((us / 1e6 / seconds).toFixed(2))),
  };
}

/** CPU time each side spends between two moments, in microseconds. */
async function cpuUsed(
  lab: Lab,
  server: Servers,
  from: number,
  seconds: number,
): Promise<Used> {
  // The searchers are children of the process that was started.
  const app = server.pids.flatMap(family);
  const read = () => ({
    app: cpuTimeUs(app),
    postgres: cpuTimeUs(family(lab.postgres.server.pid)),
  });
  await Bun.sleep(from - Date.now());
  const start = read();
  await Bun.sleep(from + seconds * 1000 - Date.now());
  const end = read();
  return { app: end.app - start.app, postgres: end.postgres - start.postgres };
}
