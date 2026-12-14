import { Histogram } from "@lab/bench-kit/histogram";

/** Starts `work` at a fixed rate, also when the work before it is not done. */
export async function pace(perSecond: number, seconds: number, work: (number: number) => Promise<unknown>) {
  const open = new Set<Promise<unknown>>();
  const startedAt = performance.now();
  const total = perSecond * seconds;
  for (let sent = 0; sent < total; await Bun.sleep(1)) {
    const due = Math.min(total, ((performance.now() - startedAt) * perSecond) / 1000);
    for (; sent < due; sent++) {
      const started = work(sent).finally(() => open.delete(started));
      open.add(started);
    }
  }
  await Promise.all(open);
}

/** Waits until `done` says yes. Returns the seconds, or null when the time was up first. */
export async function until(done: () => Promise<boolean>, mostSeconds: number): Promise<number | null> {
  const from = performance.now();
  while (performance.now() - from < mostSeconds * 1000) {
    if (await done()) return Number(((performance.now() - from) / 1000).toFixed(1));
    await Bun.sleep(100);
  }
  return null;
}

export function delays(ms: number[]) {
  const all = new Histogram();
  for (const one of ms) all.add(Math.max(0, one));
  return all.count ? { arrived: all.count, p50Ms: all.at(0.5), p99Ms: all.at(0.99), longestMs: all.at(1) } : { arrived: 0 };
}
