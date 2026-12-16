import { Histogram } from "@lab/bench-kit/histogram";
import { pinned } from "@lab/bench-kit/machine";
import { fileURLToPath } from "node:url";
import type { Lab } from "./lab";
import type { ClientsResult, Traffic } from "./run-clients";
import { MEAN_POINTS, PLAYERS, SEASON_SECONDS } from "./settings";

const START_DELAY_MS = 300;
const PROGRAM = fileURLToPath(new URL("run-clients.ts", import.meta.url));

export interface Measured {
  perSecond: number;
  errors: number;
  p50: number | null;
  p99: number | null;
}

export type Asked = Pick<Traffic, "perSecond" | "workers" | "seconds" | "mix">;

/** Sends the traffic from every CPU that Postgres and Redis do not use, and how busy Redis was meanwhile. */
export async function sendTraffic(lab: Lab, asked: Asked, seed: number) {
  const cpus = lab.clientCpus;
  const processes = await Promise.all(
    cpus.map(async (cpu, index) => {
      const path = `${lab.directory}/traffic.json.${index}`;
      const settings = {
        ...asked,
        url: lab.redisUrl,
        perSecond: asked.perSecond / cpus.length,
        players: PLAYERS,
        seasonSeconds: SEASON_SECONDS,
        meanPoints: MEAN_POINTS,
        seed: seed * 1000 + index,
      };
      await Bun.write(path, JSON.stringify(settings));
      return start(cpu, path);
    }),
  );
  try {
    await Promise.all(processes.map(({ ready }) => ready));
    const before = lab.redisCpuUs();
    const startAt = Date.now() + START_DELAY_MS;
    for (const { process } of processes) process.send(startAt);
    const results = await Promise.all(processes.map(({ result }) => result));
    const redisCores = (lab.redisCpuUs() - before) / (asked.seconds * 1e6);
    const merged = new Map<string, { latency: Histogram; errors: number }>();
    for (const { tallies } of results)
      for (const [kind, { latency, errors }] of Object.entries(tallies)) {
        const into = merged.get(kind) ?? { latency: new Histogram(), errors: 0 };
        into.latency.merge(new Histogram(latency));
        into.errors += errors;
        merged.set(kind, into);
      }
    const by: Record<string, Measured> = {};
    let total = 0;
    for (const [kind, { latency, errors }] of [...merged].sort()) {
      const done = latency.count;
      total += done;
      by[kind] = {
        perSecond: Math.round(done / asked.seconds),
        errors,
        p50: done ? latency.at(0.5) : null,
        p99: done ? latency.at(0.99) : null,
      };
    }
    return {
      by,
      perSecond: Math.round(total / asked.seconds),
      unanswered: results.reduce((sum, { unanswered }) => sum + unanswered, 0),
      redisCores: Number(redisCores.toFixed(2)),
    };
  } finally {
    for (const { process } of processes) process.kill("SIGKILL");
  }
}

function start(cpu: number, settings: string) {
  const ready = Promise.withResolvers<void>();
  const result = Promise.withResolvers<ClientsResult>();
  const child = Bun.spawn(pinned([cpu], [process.execPath, PROGRAM, settings]), {
    stdout: "inherit",
    stderr: "inherit",
    serialization: "json",
    ipc: (message) => (message === "ready" ? ready.resolve() : result.resolve(message)),
    onExit: (_, code) => {
      const ended = new Error(`A process of game servers ended with code ${code}`);
      ready.reject(ended);
      result.reject(ended);
    },
  });
  // A process that ends early is reported by whoever waits for it.
  ready.promise.catch(() => {});
  result.promise.catch(() => {});
  return { process: child, ready: ready.promise, result: result.promise };
}
