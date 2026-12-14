import { Load } from "@lab/bench-kit/load";
import type { Servers } from "@lab/bench-kit/servers";
import { cpuTimeUs, family, memoryBytes } from "@lab/bench-kit/usage";
import type { Lab } from "./lab";
import { PORT } from "./server-address";
import type { Typing } from "./typists";

const LOADER = new URL("./typists.ts", import.meta.url);
const WARM_SECONDS = 3;
const SECONDS = 10;
const TEXT = "The quick brown fox jumps over the lazy dog. ".repeat(100);

export interface TypingOptions {
  documents: number;
  people: number;
  typists: number;
  /** Key presses a second, over all typists. */
  perSecond: number;
}

export interface TypingResult {
  perSecond: number;
  passed: boolean;
  /** Edits a second that went to the server. Keys typed while one is on its way go together. */
  editsPerSecond: number;
  /** Messages a second from the server to the editors. */
  messagesPerSecond: number;
  megabytesPerSecond: number;
  /** From the key press until another editor had it. */
  seenMs: { p50: number; p95: number; p99: number; max: number };
  loadLagP99Ms: number;
  closed: number;
  lost: number;
  coresUsed: { app: number; postgres: number };
  serverMemoryMb: number;
  editsPerWrite: number;
}

/** People type in new documents on a running server, at a steady rate. */
export async function type(
  lab: Lab,
  server: Servers,
  { documents: count, people, typists, perSecond }: TypingOptions,
): Promise<TypingResult> {
  const documents = await lab.createDocuments(count, TEXT);
  const load = await Load.open<Typing>({
    loader: LOADER,
    cpus: lab.cpus.load,
    port: PORT,
    connections: count * people,
    perSecond,
    warmSeconds: WARM_SECONDS,
    seconds: SECONDS,
    traffic: {
      loaders: lab.cpus.load.length,
      documents,
      people,
      typists,
      length: TEXT.length,
    },
  });
  try {
    const { startAt, result } = load.run();
    const coresUsed = await cores(lab, server, startAt + WARM_SECONDS * 1000);
    const serverMemoryMb = Math.round(memoryBytes(server.pids) / 1e6);
    const { statuses, latency, lag } = await result;
    const rate = (name: string) => Math.round((statuses[name] ?? 0) / SECONDS);
    const seenMs = {
      p50: latency.at(0.5),
      p95: latency.at(0.95),
      p99: latency.at(0.99),
      max: latency.at(1),
    };
    const { closed = 0, lost = 0 } = statuses;
    const { edits, writes } = await lab.writes(documents);
    return {
      perSecond,
      passed: seenMs.p99 < 200 && closed === 0 && lost === 0,
      editsPerSecond: rate("sent"),
      messagesPerSecond: rate("messages"),
      megabytesPerSecond: Number((rate("bytes") / 1e6).toFixed(1)),
      seenMs,
      loadLagP99Ms: lag.at(0.99),
      closed,
      lost,
      coresUsed,
      serverMemoryMb,
      editsPerWrite: Number((edits / writes).toFixed(1)),
    };
  } finally {
    await load.close();
  }
}

/** The cores each side keeps busy while the typing is counted. */
async function cores(lab: Lab, server: Servers, from: number) {
  const read = () => ({
    app: cpuTimeUs(server.pids),
    postgres: cpuTimeUs(family(lab.postgres.pid)),
  });
  await Bun.sleep(from - Date.now());
  const start = read();
  await Bun.sleep(from + SECONDS * 1000 - Date.now());
  const end = read();
  const used = (side: "app" | "postgres") =>
    Number(((end[side] - start[side]) / 1e6 / SECONDS).toFixed(2));
  return { app: used("app"), postgres: used("postgres") };
}
