import { Histogram } from "@lab/bench-kit/histogram";
import { pinned } from "@lab/bench-kit/machine";
import { cpuTimeUs, family } from "@lab/bench-kit/usage";
import { fileURLToPath } from "node:url";
import type { Lab } from "./lab";
import type { Crowd, FansResult, FansSettings } from "./run-fans";

const START_DELAY_MS = 300;
const PROGRAM = fileURLToPath(new URL("run-fans.ts", import.meta.url));

/** Sends a crowd of fans from every CPU that Postgres does not use. */
export async function sendFans(lab: Lab, crowd: Omit<Crowd, "url">) {
  const cpus = [...lab.cpus.app, ...lab.cpus.load].slice(0, crowd.connections);
  const processes = cpus.map((cpu, number) =>
    start(cpu, {
      ...crowd,
      url: lab.url,
      number: number + 1,
      connections: Math.ceil(crowd.connections / cpus.length),
      perSecond: crowd.perSecond && crowd.perSecond / cpus.length,
    }),
  );
  try {
    await Promise.all(processes.map(({ ready }) => ready));
    const postgres = family(lab.postgres.pid);
    const usedBefore = cpuTimeUs(postgres);
    const startAt = Date.now() + START_DELAY_MS;
    for (const { process } of processes) process.send(startAt);
    const results = await Promise.all(processes.map(({ result }) => result));
    const usedUs = cpuTimeUs(postgres) - usedBefore;
    return { ...summary(results, crowd.seconds), postgresCores: round(usedUs / 1e6 / crowd.seconds) };
  } finally {
    for (const { process } of processes) process.kill("SIGKILL");
  }
}

function summary(results: FansResult[], seconds: number) {
  const total = (of: (result: FansResult) => number) => results.reduce((sum, result) => sum + of(result), 0);
  const held = merged(results.map((result) => result.held));
  const taken = merged(results.map((result) => result.taken));
  const errors: Record<string, number> = {};
  for (const result of results)
    for (const [name, count] of Object.entries(result.errors)) errors[name] = (errors[name] ?? 0) + count;
  const holds = total((r) => r.holds);
  const refusals = total((r) => r.refusals);
  return {
    holds,
    refusals,
    answersPerSecond: Math.round((holds + refusals) / seconds),
    holdsPerSecond: Math.round(holds / seconds),
    heldMs: times(held),
    refusedMs: times(taken),
    tooLate: total((r) => r.tooLate),
    waiting: total((r) => r.waiting),
    unanswered: total((r) => r.unanswered),
    errors,
  };
}

const times = (latency: Histogram) =>
  latency.count ? { p50: latency.at(0.5), p99: latency.at(0.99), longest: latency.at(1) } : null;

function merged(counts: number[][]): Histogram {
  const latency = new Histogram();
  for (const count of counts) latency.merge(new Histogram(count));
  return latency;
}

function start(cpu: number, settings: FansSettings) {
  const ready = Promise.withResolvers<void>();
  const result = Promise.withResolvers<FansResult>();
  const child = Bun.spawn(pinned([cpu], [process.execPath, PROGRAM]), {
    env: { ...Bun.env, SETTINGS: JSON.stringify(settings) },
    stdout: "inherit",
    stderr: "inherit",
    serialization: "json",
    ipc: (message) => (message === "ready" ? ready.resolve() : result.resolve(message)),
    onExit: (_, code) => {
      const ended = new Error(`A process of fans ended with code ${code}`);
      ready.reject(ended);
      result.reject(ended);
    },
  });
  // A process that ends early is reported by whoever waits for it.
  ready.promise.catch(() => {});
  result.promise.catch(() => {});
  return { process: child, ready: ready.promise, result: result.promise };
}

const round = (n: number) => Math.round(n * 100) / 100;
