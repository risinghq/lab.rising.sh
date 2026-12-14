import type { Counts } from "./counted";
import { Timeline, type Columns } from "./timeline";

export interface LoadOptions {
  perSecond: number;
  seconds: number;
  /** Sends request number `n` and returns its status. */
  send: (n: number) => Promise<number>;
  counts?: Counts;
  /** Work to start at a moment of the run, in seconds. */
  at?: { second: number; run: () => unknown };
}

export interface LoadResult {
  sent: number;
  statuses: Record<string, number>;
  latencyMs: { p50: number; p99: number; max: number };
  seconds: Columns & { p99Ms: number[] };
}

/**
 * Sends requests at a fixed rate, whether or not earlier ones were answered.
 * Latency runs from the moment a request was due, so a stall is not hidden.
 */
export async function load({ perSecond, seconds, send, counts, at }: LoadOptions): Promise<LoadResult> {
  const total = perSecond * seconds;
  const latencies = new Float64Array(total);
  const timeline = new Timeline(counts);
  const began = performance.now();
  let answered = 0;

  const issue = async (n: number) => {
    const due = began + (n / perSecond) * 1000;
    const status = await send(n);
    latencies[n] = performance.now() - due;
    timeline.answer(Math.floor(n / perSecond), status);
    answered++;
  };

  for (let n = 0; n < total; ) {
    const due = Math.min(total, Math.floor(((performance.now() - began) / 1000) * perSecond));
    for (; n < due; n++) {
      if (n % perSecond === 0) {
        timeline.nextSecond();
        if (at?.second === n / perSecond) at.run();
      }
      void issue(n);
    }
    await nextTurn();
  }
  while (answered < total) await nextTurn();

  const perSecondP99 = Array.from(
    { length: seconds },
    (_, i) => summary(latencies.subarray(i * perSecond, (i + 1) * perSecond)).p99,
  );
  return {
    sent: total,
    statuses: timeline.statuses(),
    latencyMs: summary(latencies),
    seconds: { ...timeline.columns(), p99Ms: perSecondP99 },
  };
}

// Lets the replies that are waiting come in before more requests go out.
const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

function summary(latencies: Float64Array) {
  const sorted = latencies.toSorted();
  const at = (share: number) =>
    rounded(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]!);
  return { p50: at(0.5), p99: at(0.99), max: at(1) };
}

const rounded = (value: number) => Number(value.toFixed(2));
