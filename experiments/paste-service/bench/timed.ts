import { Histogram } from "@lab/bench-kit/histogram";

/** Asks one at a time and gives the middle and the slow end of the times, in milliseconds. */
export async function timed(times: number, ask: (i: number) => Promise<unknown>) {
  const latency = new Histogram();
  for (let i = 0; i < times; i++) {
    const started = performance.now();
    await ask(i);
    latency.add(performance.now() - started);
  }
  return { times, p50: latency.at(0.5), p99: latency.at(0.99) };
}
