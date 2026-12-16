import type { Lab } from "../lab";
import { round } from "./volume";

/**
 * When the busiest database slows down, which services slow down with it? Every service that
 * calls it, directly or through others, would page on its own latency alarm.
 */
export async function alarm(lab: Lab) {
  const calls = await lab.callGraph();
  const db = calls.names.indexOf("db");
  const unnamed = new Set(["UNKNOWN", "UNAVAILABLE", "?", ""].map((name) => calls.names.indexOf(name)));
  const dbCalls = new Map<number, number>();
  const callers = new Map<number, Set<number>>();
  const services = new Set<number>();
  for (let i = 0; i < calls.length; i++) {
    const from = calls.caller[i]!;
    const to = calls.service[i]!;
    if (unnamed.has(from) || unnamed.has(to)) continue;
    services.add(from).add(to);
    if (calls.kind[i] === db) dbCalls.set(to, (dbCalls.get(to) ?? 0) + 1);
    else if (from !== to) (callers.get(to) ?? callers.set(to, new Set()).get(to)!).add(from);
  }
  const [busiest] = [...dbCalls].sort((a, b) => b[1] - a[1])[0]!;
  const reach = new Set<number>();
  for (let i = 0; i < calls.length; i++) if (calls.service[i] === busiest && calls.kind[i] === db) reach.add(calls.caller[i]!);
  const direct = reach.size;
  const queue = [...reach];
  while (queue.length) {
    for (const caller of callers.get(queue.pop()!) ?? []) {
      if (reach.has(caller)) continue;
      reach.add(caller);
      queue.push(caller);
    }
  }
  const traces = new Set<number>();
  const touched = new Set<number>();
  for (let i = 0; i < calls.length; i++) {
    traces.add(calls.trace[i]!);
    if (calls.service[i] === busiest && calls.kind[i] === db) touched.add(calls.trace[i]!);
  }
  return {
    services: services.size,
    databaseCalls: dbCalls.get(busiest)!,
    callDirectly: direct,
    slowedWithIt: reach.size,
    shareOfServices: round(reach.size / services.size),
    traces: traces.size,
    shareOfTraces: round(touched.size / traces.size),
  };
}
