/**
 * Counts views of one popular video three ways: every view adds one to the
 * video's row, every view adds one to one of 16 rows, and every view writes a
 * line to a log that a job adds up every few seconds.
 */
import { Histogram } from "@lab/bench-kit/histogram";
import { SQL } from "bun";
import { round, type Lab } from "../lab";
import { ROLL_SECONDS, VIEW_CLIENTS, VIEW_SECONDS } from "../settings";

const SLOTS = 16;
const SCHEMA = `
DROP TABLE IF EXISTS videos, video_slots, view_log;
CREATE TABLE videos (id int PRIMARY KEY, views bigint NOT NULL DEFAULT 0);
CREATE TABLE video_slots (video int, slot int, views bigint NOT NULL DEFAULT 0, PRIMARY KEY (video, slot));
CREATE TABLE view_log (video int NOT NULL);
INSERT INTO videos (id) VALUES (1);
INSERT INTO video_slots (video, slot) SELECT 1, s FROM generate_series(0, ${SLOTS - 1}) s;
`;
const ROLL = `
WITH moved AS (DELETE FROM view_log RETURNING video)
UPDATE videos SET views = views + n FROM (SELECT video, count(*) AS n FROM moved GROUP BY video) c WHERE id = c.video`;

type Way = "row" | "slots" | "log";

export async function views(lab: Lab) {
  const postgres = await lab.postgres();
  await postgres.query("postgres", (sql) => sql.unsafe("DROP DATABASE IF EXISTS views"));
  await postgres.query("postgres", (sql) => sql.unsafe("CREATE DATABASE views"));
  const sql = new SQL(postgres.url("views"), { max: VIEW_CLIENTS + 1 });
  try {
    const out: Record<string, object> = {};
    for (const way of ["row", "slots", "log"] as Way[]) {
      await sql.unsafe(SCHEMA);
      out[way] = await count(sql, way);
    }
    return { clients: VIEW_CLIENTS, seconds: VIEW_SECONDS, slots: SLOTS, rollSeconds: ROLL_SECONDS, ways: out };
  } finally {
    await sql.close();
  }
}

/** VIEW_CLIENTS clients each add a view, wait for the answer and add the next, for VIEW_SECONDS. */
async function count(sql: SQL, way: Way) {
  const latency = new Histogram();
  const rolls: number[] = [];
  let views = 0;
  const started = performance.now();
  const end = started + VIEW_SECONDS * 1000;
  const add = {
    row: () => sql`UPDATE videos SET views = views + 1 WHERE id = 1`,
    slots: () => sql`UPDATE video_slots SET views = views + 1 WHERE video = 1 AND slot = ${Math.floor(Math.random() * SLOTS)}`,
    log: () => sql`INSERT INTO view_log (video) VALUES (1)`,
  }[way];
  const roll = async () => {
    const begun = performance.now();
    await sql.unsafe(ROLL);
    rolls.push(performance.now() - begun);
  };
  const client = async () => {
    while (performance.now() < end) {
      const begun = performance.now();
      await add();
      latency.add(performance.now() - begun);
      views++;
    }
  };
  const roller = async () => {
    while (performance.now() + ROLL_SECONDS * 1000 < end) {
      await Bun.sleep(ROLL_SECONDS * 1000);
      await roll();
    }
  };
  await Promise.all([...Array.from({ length: VIEW_CLIENTS }, client), ...(way === "log" ? [roller()] : [])]);
  const seconds = (performance.now() - started) / 1000;
  if (way === "log") await roll();
  const [{ counted }] = await (way === "slots"
    ? sql`SELECT sum(views)::bigint AS counted FROM video_slots WHERE video = 1`
    : sql`SELECT views AS counted FROM videos WHERE id = 1`);
  return {
    views,
    perSecond: Math.round(views / seconds),
    p50Ms: round(latency.at(0.5)),
    p99Ms: round(latency.at(0.99)),
    countedRight: Number(counted) === views,
    ...(way === "log" ? { rolls: rolls.length, slowestRollMs: round(Math.max(...rolls)) } : {}),
  };
}
