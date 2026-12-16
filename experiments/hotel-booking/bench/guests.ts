import { Histogram } from "@lab/bench-kit/histogram";
import { pinned } from "@lab/bench-kit/machine";
import { cpuTimeUs, family } from "@lab/bench-kit/usage";
import { fileURLToPath } from "node:url";
import type { Lab } from "./lab";
import type { Guests, GuestsResult, GuestsSettings } from "./run-guests";

const START_DELAY_MS = 300;
const PROGRAM = fileURLToPath(new URL("run-guests.ts", import.meta.url));

/** Starts every group of guests at the same moment, each on its own CPUs of the load share. */
export async function sendGuests(lab: Lab, groups: (Guests & { searchOnCopy?: boolean })[]) {
  const cpus = lab.cpus.load;
  const each = Math.max(1, Math.floor(cpus.length / groups.length));
  const processes = groups.map((group, g) => {
    const mine = cpus.slice(g * each, g * each + each);
    const share = (n: number) => n / mine.length;
    return mine.map((cpu, i) =>
      start(cpu, {
        ...group,
        ...("perSecond" in group ? { perSecond: share(group.perSecond) } : {}),
        connections: Math.ceil(share(group.connections)),
        primaryUrl: lab.primaryUrl,
        copyUrl: lab.copyUrl,
        number: g * 1000 + i + 1,
      }),
    );
  });
  const all = processes.flat();
  try {
    await Promise.all(all.map(({ ready }) => ready));
    const primary = family(lab.primary.pid);
    const copy = family(lab.copy.pid);
    const before = { primary: cpuTimeUs(primary), copy: cpuTimeUs(copy) };
    const startAt = Date.now() + START_DELAY_MS;
    for (const { process } of all) process.send(startAt);
    const results = await Promise.all(processes.map((group) => Promise.all(group.map(({ result }) => result))));
    const seconds = (Date.now() - startAt) / 1000;
    return {
      seconds: round(seconds),
      primaryCores: round((cpuTimeUs(primary) - before.primary) / 1e6 / seconds),
      copyCores: round((cpuTimeUs(copy) - before.copy) / 1e6 / seconds),
      groups: results.map(summary),
    };
  } finally {
    for (const { process } of all) process.kill("SIGKILL");
  }
}

export type GroupSummary = ReturnType<typeof summary>;

function summary(results: GuestsResult[]) {
  const total = (of: (result: GuestsResult) => number) => results.reduce((sum, result) => sum + of(result), 0);
  const errors: Record<string, number> = {};
  for (const result of results)
    for (const [name, count] of Object.entries(result.errors)) errors[name] = (errors[name] ?? 0) + count;
  return {
    booked: total((r) => r.booked),
    full: total((r) => r.full),
    gaveUp: total((r) => r.gaveUp),
    deadlocks: total((r) => r.deadlocks),
    checkRefused: total((r) => r.checkRefused),
    bookMs: times(merged(results.map((r) => r.bookMs))),
    searches: total((r) => r.searches),
    searchMs: times(merged(results.map((r) => r.searchMs))),
    noOffer: total((r) => r.noOffer),
    fromSearch: { booked: total((r) => r.fromSearch.booked), full: total((r) => r.fromSearch.full) },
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

function start(cpu: number, settings: GuestsSettings) {
  const ready = Promise.withResolvers<void>();
  const result = Promise.withResolvers<GuestsResult>();
  const child = Bun.spawn(pinned([cpu], [process.execPath, PROGRAM]), {
    env: { ...Bun.env, SETTINGS: JSON.stringify(settings) },
    stdout: "inherit",
    stderr: "inherit",
    serialization: "json",
    ipc: (message) => (message === "ready" ? ready.resolve() : result.resolve(message)),
    onExit: (_, code) => {
      const ended = new Error(`A process of guests ended with code ${code}`);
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
