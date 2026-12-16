import { Histogram } from "@lab/bench-kit/histogram";

export const TIMED_OUT = Symbol("timed out");

/** The work's result, or TIMED_OUT once it has taken this long. The work may still finish later. */
export async function within<T>(work: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  work.catch(() => {});
  let timer: Timer | undefined;
  const late = new Promise<typeof TIMED_OUT>((resolve) => (timer = setTimeout(() => resolve(TIMED_OUT), ms)));
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Does the work this many times, a few at once, and counts how long each took. */
export async function timeEach(times: number, atOnce: number, work: (i: number) => Promise<void>): Promise<Histogram> {
  const latency = new Histogram();
  let next = 0;
  const worker = async () => {
    while (next < times) {
      const i = next++;
      const started = performance.now();
      await work(i);
      latency.add(performance.now() - started);
    }
  };
  await Promise.all(Array.from({ length: atOnce }, worker));
  return latency;
}

export const summary = (latency: Histogram) => ({
  count: latency.count,
  p50: latency.at(0.5),
  p90: latency.at(0.9),
  p99: latency.at(0.99),
});

/** Order ids that no two runs or regions share. */
let lastOrder = 0;
export const nextOrder = () => ++lastOrder;
