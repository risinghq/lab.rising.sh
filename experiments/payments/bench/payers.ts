import { Histogram } from "@lab/bench-kit/histogram";
import { pinned } from "@lab/bench-kit/machine";
import { cpuTimeUs, family } from "@lab/bench-kit/usage";
import { fileURLToPath } from "node:url";
import type { Lab } from "./lab";
import type { Payers, PayersResult, PayersSettings } from "./run-payers";

const START_DELAY_MS = 300;
const PROGRAM = fileURLToPath(new URL("run-payers.ts", import.meta.url));

/** Takes payments from every CPU that Postgres does not use. */
export async function takePayments(lab: Lab, payers: Omit<Payers, "url">) {
  const cpus = [...lab.cpus.app, ...lab.cpus.load].slice(0, payers.connections);
  const processes = cpus.map((cpu, number) =>
    start(cpu, {
      ...payers,
      url: lab.url,
      number: number + 1,
      connections: Math.ceil(payers.connections / cpus.length),
      perSecond: payers.perSecond / cpus.length,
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
    const total = (of: (result: PayersResult) => number) => results.reduce((sum, result) => sum + of(result), 0);
    const own = new Histogram();
    for (const result of results) own.merge(new Histogram(result.own));
    const paid = total(({ paid }) => paid);
    return {
      paid,
      unanswered: total(({ unanswered }) => unanswered),
      errors: total(({ errors }) => errors),
      ownMs: paid ? { p50: own.at(0.5), p99: own.at(0.99), longest: own.at(1) } : null,
      postgresCpuUsAPayment: paid ? Math.round(usedUs / paid) : null,
    };
  } finally {
    for (const { process } of processes) process.kill("SIGKILL");
  }
}

function start(cpu: number, settings: PayersSettings) {
  const ready = Promise.withResolvers<void>();
  const result = Promise.withResolvers<PayersResult>();
  const child = Bun.spawn(pinned([cpu], [process.execPath, PROGRAM]), {
    env: { ...Bun.env, SETTINGS: JSON.stringify(settings) },
    stdout: "inherit",
    stderr: "inherit",
    serialization: "json",
    ipc: (message) => (message === "ready" ? ready.resolve() : result.resolve(message)),
    onExit: (_, code) => {
      const ended = new Error(`A process of payers ended with code ${code}`);
      ready.reject(ended);
      result.reject(ended);
    },
  });
  // A process that ends early is reported by whoever waits for it.
  ready.promise.catch(() => {});
  result.promise.catch(() => {});
  return { process: child, ready: ready.promise, result: result.promise };
}
