import { rankOf } from "../../src/board";
import type { Lab } from "../lab";
import { PLAYERS } from "../settings";

const TRIES = 5;
const REDIS_TRIES = 1000;
const BUSY_SECONDS = 10;
const BUSY_CONNECTIONS = 8;

/** Places on the board, from the top. */
const places = (): Record<string, number> => ({
  "10th": 10,
  "1,000th": 1000,
  "top 1%": Math.round(PLAYERS / 100),
  middle: Math.round(PLAYERS / 2),
  last: PLAYERS,
});

/** A player's rank by counting the better scores in Postgres, against asking Redis. */
export async function count(lab: Lab) {
  const filled = await lab.fill();
  await lab.ensureBuilt();
  const out: Record<string, object> = {};
  for (const [name, place] of Object.entries(places())) {
    const [player] = await lab.sql`SELECT id, score FROM players ORDER BY score DESC, id OFFSET ${place - 1} LIMIT 1`;
    const score = String(player.score);
    const times: number[] = [];
    let counted = 0;
    for (let i = 0; i < TRIES; i++) {
      const started = performance.now();
      const [row] = await lab.sql`SELECT count(*)::int AS above FROM players WHERE score > ${score}::bigint`;
      times.push(performance.now() - started);
      counted = row.above;
    }
    const [plan] = await lab.sql.unsafe(
      `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT count(*) FROM players WHERE score > ${Number(score)}`,
    );
    const scan = plan["QUERY PLAN"][0].Plan.Plans[0];
    const redisTimes: number[] = [];
    let redisRank = 0;
    for (let i = 0; i < REDIS_TRIES; i++) {
      const started = performance.now();
      redisRank = (await rankOf(lab.redis.client, player.id))!;
      redisTimes.push(performance.now() - started);
    }
    out[name] = {
      place,
      postgresRank: counted + 1,
      postgresMs: median(times),
      scan: scan["Node Type"],
      entriesRead: scan["Actual Rows"],
      pagesRead: scan["Shared Hit Blocks"] + (scan["Shared Read Blocks"] ?? 0),
      redisRank,
      redisMs: median(redisTimes),
    };
  }
  return { filled, places: out, middleUnderLoad: await busy(lab) };
}

/** Counts for the middle player from several connections at once, for a while. */
async function busy(lab: Lab) {
  const [player] = await lab.sql`SELECT score FROM players ORDER BY score DESC OFFSET ${Math.round(PLAYERS / 2)} LIMIT 1`;
  const score = String(player.score);
  const before = lab.postgresCpuUs();
  const began = performance.now();
  const end = began + BUSY_SECONDS * 1000;
  let done = 0;
  await Promise.all(
    Array.from({ length: BUSY_CONNECTIONS }, async () => {
      while (performance.now() < end) {
        await lab.sql`SELECT count(*) FROM players WHERE score > ${score}::bigint`;
        done++;
      }
    }),
  );
  // The last counts end after the planned time.
  const seconds = (performance.now() - began) / 1000;
  const cores = (lab.postgresCpuUs() - before) / (seconds * 1e6);
  return {
    connections: BUSY_CONNECTIONS,
    postgresCpus: lab.cpus.postgres.length,
    perSecond: Number((done / seconds).toFixed(1)),
    postgresCores: Number(cores.toFixed(2)),
  };
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return Number(sorted[Math.floor(sorted.length / 2)]!.toPrecision(3));
};
