import { Histogram } from "@lab/bench-kit/histogram";
import type { Lab } from "../lab";
import { MIN_CALLS, MIN_PODS } from "../settings";
import { round } from "./volume";

const SHARE = 0.99;
/** How close to the true p99 an answer must be to count as right. */
const CLOSE = 0.1;

/**
 * Real response times of services that run on many pods. Each way of joining the pods' p99s
 * is compared with the p99 of all their calls together.
 */
export async function p99(lab: Lab) {
  const calls = await lab.callGraph();
  const services = new Map<number, Map<number, number[]>>();
  const unnamed = new Set(["UNKNOWN", "UNAVAILABLE", "?", ""].map((name) => calls.names.indexOf(name)));
  for (let i = 0; i < calls.length; i++) {
    if (unnamed.has(calls.pod[i]!) || unnamed.has(calls.service[i]!)) continue;
    const pods = services.get(calls.service[i]!) ?? services.set(calls.service[i]!, new Map()).get(calls.service[i]!)!;
    const times = pods.get(calls.pod[i]!) ?? pods.set(calls.pod[i]!, []).get(calls.pod[i]!)!;
    times.push(calls.ms[i]!);
  }
  const ratios = { mean: [] as number[], highest: [] as number[], counts: [] as number[] };
  for (const pods of services.values()) {
    const all = [...pods.values()].flat();
    if (pods.size < MIN_PODS || all.length < MIN_CALLS) continue;
    const truth = percentile(all);
    if (truth === 0) continue;
    const each = [...pods.values()].map(percentile);
    const merged = new Histogram();
    for (const times of pods.values()) {
      const histogram = new Histogram();
      for (const ms of times) histogram.add(ms);
      merged.merge(histogram);
    }
    ratios.mean.push(each.reduce((a, b) => a + b, 0) / each.length / truth);
    ratios.highest.push(Math.max(...each) / truth);
    ratios.counts.push(merged.at(SHARE) / truth);
  }
  return {
    calls: calls.length,
    services: ratios.mean.length,
    minPods: MIN_PODS,
    minCalls: MIN_CALLS,
    close: CLOSE,
    ways: Object.fromEntries(Object.entries(ratios).map(([way, list]) => [way, summary(list)])),
  };
}

/** The value that this share of the times do not exceed. */
function percentile(times: number[]): number {
  const sorted = Float64Array.from(times).sort();
  return sorted[Math.max(0, Math.ceil(sorted.length * SHARE) - 1)]!;
}

function summary(ratios: number[]) {
  const sorted = [...ratios].sort((a, b) => a - b);
  const at = (share: number) => round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]!);
  return {
    close: round(ratios.filter((r) => Math.abs(r - 1) <= CLOSE).length / ratios.length),
    tooLow: round(ratios.filter((r) => r < 1 - CLOSE).length / ratios.length),
    tooHigh: round(ratios.filter((r) => r > 1 + CLOSE).length / ratios.length),
    lowest: at(0),
    median: at(0.5),
    highest: at(1),
  };
}
