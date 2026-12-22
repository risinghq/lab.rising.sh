import { Histogram } from "@lab/bench-kit/histogram";
import { pinned } from "@lab/bench-kit/machine";
import { fileURLToPath } from "node:url";
import type { Cluster, Lab } from "./lab";
import type { ClientsResult, Traffic } from "./run-clients";

const START_DELAY_MS = 300;
const PROGRAM = fileURLToPath(new URL("run-clients.ts", import.meta.url));

export interface Measured {
  done: number;
  perSecond: number;
  errors: number;
  p50: number | null;
  p99: number | null;
}

/** Sends the traffic from every CPU that the shards do not use, and what each shard's processor did meanwhile. */
export async function sendTraffic(lab: Lab, cluster: Cluster, traffic: Omit<Traffic, "urls">, seed: number) {
  const cpus = lab.clientCpus;
  const file = `${lab.directory}/traffic.json`;
  const processes = await Promise.all(
    cpus.map(async (cpu, index) => {
      const path = `${file}.${index}`;
      await Bun.write(
        path,
        JSON.stringify({
          ...traffic,
          urls: cluster.urls,
          perSecond: traffic.perSecond / cpus.length,
          number: index + 1,
          seed: seed * 1000 + index,
        }),
      );
      return start(cpu, path);
    }),
  );
  try {
    await Promise.all(processes.map(({ ready }) => ready));
    const before = cluster.cpuUs();
    const startAt = Date.now() + START_DELAY_MS;
    for (const { process } of processes) process.send(startAt);
    const results = await Promise.all(processes.map(({ result }) => result));
    const after = cluster.cpuUs();
    const busy = after.map((us, shard) => Number(((us - before[shard]!) / (traffic.seconds * 1e6)).toFixed(2)));
    const merged = new Map<string, { latency: Histogram; errors: number }>();
    for (const { tallies } of results)
      for (const [name, { latency, errors }] of Object.entries(tallies)) {
        const into = merged.get(name) ?? { latency: new Histogram(), errors: 0 };
        into.latency.merge(new Histogram(latency));
        into.errors += errors;
        merged.set(name, into);
      }
    const by: Record<string, Measured> = {};
    for (const [name, { latency, errors }] of [...merged].sort()) {
      const done = latency.count;
      by[name] = {
        done,
        perSecond: Math.round(done / traffic.seconds),
        errors,
        p50: done ? latency.at(0.5) : null,
        p99: done ? latency.at(0.99) : null,
      };
    }
    return {
      by,
      unanswered: results.reduce((sum, { unanswered }) => sum + unanswered, 0),
      /** Cores of processor time each shard used, a second. */
      shardCores: busy,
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
      const ended = new Error(`A process of clients ended with code ${code}`);
      ready.reject(ended);
      result.reject(ended);
    },
  });
  // A process that ends early is reported by whoever waits for it.
  ready.promise.catch(() => {});
  result.promise.catch(() => {});
  return { process: child, ready: ready.promise, result: result.promise };
}
