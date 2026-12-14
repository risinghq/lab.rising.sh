import { Histogram } from "@lab/bench-kit/histogram";
import { PostgresStore } from "../../src/postgres-store";
import type { Lab } from "../lab";
import { timed } from "../timing";

/** Long enough to meet the pauses of a disk, which are rare. */
const SECONDS = 150;
const PAUSE_MS = 100;

/** How long the log takes to keep some edits, one write after another. Every edit waits for this before others see it. */
export const logWrite = (lab: Lab) => lab.diskAndMemory(writes);

async function writes(lab: Lab) {
  const results: Record<string, WriteTimes> = {};
  for (const edits of [1, 100]) {
    results[`${edits}edits`] = await write(lab, edits);
    console.log(`  ${edits} edits ${JSON.stringify(results[`${edits}edits`])}`);
  }
  return results;
}

interface WriteTimes {
  writes: number;
  ms: { p50: number; p95: number; p99: number; max: number };
  /** Each write that took over 100 ms. */
  pausesMs: number[];
}

async function write(lab: Lab, editsAtOnce: number): Promise<WriteTimes> {
  const [documentId] = (await lab.createDocuments(1, "")) as [number];
  const store = new PostgresStore(lab.sql);
  const session = crypto.randomUUID();
  const times = new Histogram();
  const pausesMs: number[] = [];
  let version = 0;
  const end = performance.now() + SECONDS * 1000;
  while (performance.now() < end) {
    const edits = Array.from({ length: editsAtOnce }, () => ({
      documentId,
      version: ++version,
      session,
      change: ["a"],
      length: version,
    }));
    const { ms, value } = await timed(() => store.append(edits));
    if (!value) throw new Error("The log refused an edit");
    times.add(ms);
    if (ms > PAUSE_MS) pausesMs.push(Math.round(ms));
  }
  return {
    writes: times.count,
    ms: {
      p50: times.at(0.5),
      p95: times.at(0.95),
      p99: times.at(0.99),
      max: times.at(1),
    },
    pausesMs,
  };
}
