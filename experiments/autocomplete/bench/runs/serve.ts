import { seeded } from "@lab/bench-kit/random";
import { liveTop, storedTop, type Suggestion } from "../../src/suggest";
import type { Lab } from "../lab";
import { askedPrefixes, typedSample } from "../sample";
import { SECONDS } from "../settings";

const CONNECTIONS = 32;
const MAP_LOOKUPS = 5_000_000;

/** Answers per second from the stored lists, from counting live, and from memory. */
export async function serve(lab: Lab) {
  const asked = [...askedPrefixes(await typedSample(lab))];
  shuffle(asked, seeded(7));
  return {
    asks: asked.length,
    stored: await answer(lab, asked, storedTop),
    live: await answer(lab, asked, liveTop),
    memory: await inMemory(lab, asked),
  };
}

/** Each connection asks the next beginning as soon as the last answer comes back. */
async function answer(lab: Lab, asked: string[], top: (sql: Lab["sql"], prefix: string) => Promise<Suggestion[]>) {
  const before = lab.postgresCpuUs();
  const end = performance.now() + SECONDS * 1000;
  let next = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: CONNECTIONS }, async () => {
      while (performance.now() < end) {
        await top(lab.sql, asked[next++ % asked.length]!);
        done++;
      }
    }),
  );
  const cores = (lab.postgresCpuUs() - before) / (SECONDS * 1e6);
  return {
    connections: CONNECTIONS,
    postgresCpus: lab.cpus.postgres.length,
    perSecond: Math.round(done / SECONDS),
    postgresCores: Number(cores.toFixed(2)),
  };
}

/** Every stored list loaded into one map, as a server would hold them. */
async function inMemory(lab: Lab, asked: string[]) {
  const heapBefore = process.memoryUsage().rss;
  const started = performance.now();
  const lists = new Map<string, string[]>();
  const rows = await lab.sql`SELECT prefix, top FROM suggestions`;
  for (const row of rows) lists.set(row.prefix, row.top);
  const loadSeconds = (performance.now() - started) / 1000;
  const rss = process.memoryUsage().rss - heapBefore;
  const lookups = Math.min(MAP_LOOKUPS, asked.length * 10);
  const t = performance.now();
  let found = 0;
  for (let i = 0; i < lookups; i++) if (lists.get(asked[i % asked.length]!)) found++;
  const perSecond = Math.round(lookups / ((performance.now() - t) / 1000));
  return {
    lists: lists.size,
    loadSeconds: Number(loadSeconds.toFixed(1)),
    memoryMb: Math.round(rss / 2 ** 20),
    perSecondOneCore: perSecond,
    found: Number((found / lookups).toFixed(3)),
  };
}

function shuffle<T>(items: T[], random: () => number): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
}
