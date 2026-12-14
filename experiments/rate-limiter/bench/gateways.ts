import { Histogram } from "@lab/bench-kit/histogram";
import { pinned } from "@lab/bench-kit/machine";
import { fileURLToPath } from "node:url";
import type { GatewayResult, GatewaySettings, Traffic } from "./run-gateways";

const START_DELAY_MS = 300;

export interface KindResult {
  allowed: number;
  refused: number;
  latency: Histogram;
}

export interface FleetResult {
  phases: Record<string, KindResult>[];
  waiting: number;
  unanswered: number;
}

/** Runs the fleet on these CPUs, one process for each. `meanwhile` starts with the traffic. */
export async function runFleet(
  traffic: Traffic,
  cpus: number[],
  meanwhile: (startAt: number) => Promise<void> = async () => {},
): Promise<FleetResult> {
  const numbers = Array.from({ length: traffic.fleet }, (_, n) => n);
  const processes = cpus.map((cpu, i) =>
    start(cpu, { ...traffic, processes: cpus.length, gateways: numbers.filter((n) => n % cpus.length === i) }),
  );
  try {
    await Promise.all(processes.map(({ ready }) => ready));
    const startAt = Date.now() + START_DELAY_MS;
    for (const { process } of processes) process.send(startAt);
    const [results] = await Promise.all([Promise.all(processes.map(({ result }) => result)), meanwhile(startAt)]);
    return merge(results);
  } finally {
    for (const { process } of processes) process.kill("SIGKILL");
  }
}

function start(cpu: number, settings: GatewaySettings) {
  const ready = Promise.withResolvers<void>();
  const result = Promise.withResolvers<GatewayResult>();
  const program = fileURLToPath(new URL("run-gateways.ts", import.meta.url));
  const child = Bun.spawn(pinned([cpu], [process.execPath, program]), {
    env: { ...Bun.env, SETTINGS: JSON.stringify(settings) },
    stdout: "inherit",
    stderr: "inherit",
    serialization: "json",
    ipc: (message) => (message === "ready" ? ready.resolve() : result.resolve(message)),
    onExit: (_, code) => {
      const ended = new Error(`A gateway process ended with code ${code}`);
      ready.reject(ended);
      result.reject(ended);
    },
  });
  // A process that ends early is reported by whoever waits for it.
  ready.promise.catch(() => {});
  result.promise.catch(() => {});
  return { process: child, ready: ready.promise, result: result.promise };
}

function merge(results: GatewayResult[]): FleetResult {
  const phases = results[0]!.phases.map((phase, i) =>
    Object.fromEntries(
      Object.keys(phase).map((name) => {
        const counts = results.map((result) => result.phases[i]![name]!);
        const latency = new Histogram();
        for (const count of counts) latency.merge(new Histogram(count.latency));
        return [name, { allowed: sum(counts.map((c) => c.allowed)), refused: sum(counts.map((c) => c.refused)), latency }];
      }),
    ),
  );
  return {
    phases,
    waiting: sum(results.map(({ waiting }) => waiting)),
    unanswered: sum(results.map(({ unanswered }) => unanswered)),
  };
}

const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);
