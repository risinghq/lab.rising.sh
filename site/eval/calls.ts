// What every evaluation does: it calls the paid API a few at a time, and it
// counts what the calls cost and how long they took.

import { askClaude, costOf, type Message, type Usage } from "../worker/claude.ts";

const AT_ONCE = 6;

const key = process.env.ANTHROPIC_API_KEY;
if (!key) throw new Error("Set ANTHROPIC_API_KEY");

/** Print every case, and not only the ones with a fault. */
export const show = Bun.argv.includes("--show");

const times = Number(Bun.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? 1);

export interface Call {
  message: Message;
  ms: number;
}

export async function call(body: object): Promise<Call> {
  const started = performance.now();
  const message = await askClaude(key!, body);
  return { message, ms: performance.now() - started };
}

/** Runs every case as many times as the command line asks for. */
export async function runAll<Case, Run>(
  cases: Case[],
  run: (each: Case) => Promise<Run>,
): Promise<Run[]> {
  const all = Array.from({ length: times }, () => cases).flat();
  const runs: Run[] = [];
  for (let at = 0; at < all.length; at += AT_ONCE) {
    runs.push(...(await Promise.all(all.slice(at, at + AT_ONCE).map(run))));
  }
  return runs;
}

/** One line for a case, with its faults under it. */
export function printCase(name: string, faults: string[]) {
  console.log(`${faults.length ? "✗" : "✓"} ${name}${faults.map((f) => `\n    ${f}`).join("")}`);
}

const inputOf = (usage: Usage) =>
  usage.input_tokens +
  (usage.cache_creation_input_tokens ?? 0) +
  (usage.cache_read_input_tokens ?? 0);

export function priceAndSpeed(calls: Call[]) {
  const usages = calls.map(({ message }) => message.usage);
  const mean = (pick: (usage: Usage) => number) =>
    usages.reduce((total, usage) => total + pick(usage), 0) / usages.length;
  const perThousand = (pick: (usage: Usage) => number) => Number((mean(pick) * 1000).toFixed(3));
  const latency = calls.map(({ ms }) => Math.round(ms)).sort((a, b) => a - b);
  return {
    dollarsPerThousandCalls: perThousand(costOf),
    withoutCache: perThousand((usage) =>
      costOf({ input_tokens: inputOf(usage), output_tokens: usage.output_tokens }),
    ),
    inputTokens: Math.round(mean(inputOf)),
    outputTokens: Math.round(mean((usage) => usage.output_tokens)),
    medianMs: latency[Math.floor(latency.length / 2)]!,
    p95Ms: latency[Math.floor(latency.length * 0.95)]!,
  };
}
