import { Load } from "@lab/bench-kit/load";
import { Servers } from "@lab/bench-kit/servers";
import { cpuTimeUs, family } from "@lab/bench-kit/usage";
import type { FanOutSettings } from "../src/run-fan-out";
import type { ServerSettings } from "../src/run-server";
import type { Lab } from "./lab";
import type { Traffic, Visits } from "./loader";

const PORT = 18090;
const CONNECTIONS = 400;

export const startWorkers = (
  lab: Lab,
  processes: number,
  settings: Pick<FanOutSettings, "takesTurns"> & Partial<FanOutSettings>,
) =>
  Servers.start({
    main: new URL("../src/run-fan-out.ts", import.meta.url),
    processes,
    cpus: lab.cpus.load,
    settings: { ...lab.addresses, followers: 1000, ...settings },
  });

export const startServers = (lab: Lab, settings: Partial<ServerSettings> = {}) =>
  Servers.start({
    main: new URL("../src/run-server.ts", import.meta.url),
    processes: lab.cpus.app.length,
    cpus: lab.cpus.app,
    settings: {
      ...lab.addresses,
      port: PORT,
      connections: 8,
      builds: { atOnce: 2, mayWait: 200 },
      ...settings,
    },
  });

let loads = 0;

/** People who open their feed at a steady rate. */
export const openLoad = (
  lab: Lab,
  {
    traffic,
    ...options
  }: { perSecond: number; warmSeconds?: number; seconds: number; traffic: Visits },
) =>
  Load.open<Traffic>({
    loader: new URL("loader.ts", import.meta.url),
    cpus: lab.cpus.load,
    port: PORT,
    connections: CONNECTIONS,
    warmSeconds: 2,
    traffic: { ...traffic, seed: ++loads },
    ...options,
  });

/** CPU time of each part of the system so far, in microseconds. */
export function cpuOf(lab: Lab, servers: Servers) {
  return {
    servers: cpuTimeUs(servers.pids),
    redis: cpuTimeUs([lab.redisServer.pid]),
    postgres: cpuTimeUs(family(lab.postgres.pid)),
  };
}

/** Waits until every post is in the lists. */
export async function untilSpread(lab: Lab, seconds: number): Promise<void> {
  const last = performance.now() + seconds * 1000;
  while ((await lab.sql`SELECT 1 FROM fan_out LIMIT 1`).length) {
    if (performance.now() > last) throw new Error("The posts took too long");
    await Bun.sleep(50);
  }
}

export const rounded = (value: number) => Number(value.toPrecision(3));
