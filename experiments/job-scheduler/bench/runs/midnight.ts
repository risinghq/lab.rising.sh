import { JOBS, type Lab, MIDNIGHT } from "../lab";
import { startSchedulers, startWorkers, until } from "../processes";

const MACHINES = 6;
const JOB_MS = 1000;
/** The workers can end this many jobs a second: 2.5 times the ordinary ones. */
const CAPACITY = MIDNIGHT / 80;
const ORDINARY = CAPACITY / 2.5;
const MIDNIGHT_AT = 15;
const ORDINARY_SECONDS = 200;
/** Time to write the plan into rows all over the table before its first job is due. */
const PREPARE_SECONDS = Number(Bun.env.PREPARE_SECONDS ?? 900);

/** Ordinary jobs all the time, and 200 seconds' worth of them once more at midnight. */
async function night(lab: Lab, flexibleShare: number) {
  const { sql } = lab;
  await lab.clear();
  const ordinary = ORDINARY * ORDINARY_SECONDS;
  const step = Math.floor(JOBS / (ordinary + MIDNIGHT));
  const from = new Date(Date.now() + PREPARE_SECONDS * 1000);
  await sql`
    UPDATE jobs SET
      exact = n <= ${ordinary}::int OR n > ${ordinary}::int + ${Math.round(MIDNIGHT * flexibleShare)}::int,
      next_run = ${from}::timestamptz + interval '1 second' * CASE WHEN n <= ${ordinary}::int
        THEN n / ${ORDINARY}::float8 ELSE ${MIDNIGHT_AT}::int END
    FROM generate_series(1, ${ordinary + MIDNIGHT}::int) n
    WHERE jobs.id = n * ${step}::bigint`;
  await sql`VACUUM ANALYZE jobs`;
  if (Date.now() > from.getTime()) throw new Error("The jobs were not ready in time");

  const schedulers = await startSchedulers(lab, 2, { batch: 1000, pauseMs: 200 });
  const workers = await startWorkers(lab, MACHINES, {
    slots: Math.ceil((CAPACITY * JOB_MS) / 1000 / MACHINES),
    jobMs: JOB_MS,
    silentSeconds: 60,
    pauseMs: 200,
    writes: false,
  });
  try {
    await until(async () => {
      const [{ ended }] = await sql`SELECT count(*)::int AS ended FROM runs WHERE ended_at IS NOT NULL`;
      return ended === ordinary + MIDNIGHT;
    }, PREPARE_SECONDS + 600);
  } finally {
    await schedulers.stop();
    await workers.stop();
  }
  const rows = await sql`
    SELECT exact, count(*)::int AS runs,
      round(percentile_cont(0.5) WITHIN GROUP (ORDER BY late)::numeric, 1)::float8 AS "p50Late",
      round(percentile_cont(0.99) WITHIN GROUP (ORDER BY late)::numeric, 1)::float8 AS "p99Late",
      round(max(late)::numeric, 1)::float8 AS "longestLate",
      round(max(queued)::numeric, 1)::float8 AS "longestStart"
    FROM (
      SELECT exact, extract(epoch FROM started_at - planned_at) AS late,
        extract(epoch FROM created_at - planned_at) AS queued
      FROM runs WHERE planned_at >= ${from}::timestamptz + interval '1 second' * ${MIDNIGHT_AT}::int
    ) r GROUP BY exact ORDER BY exact DESC`;
  const [{ first }] = await sql`
    SELECT extract(epoch FROM max(created_at) - min(planned_at))::float8 AS first
    FROM runs WHERE planned_at = ${from}::timestamptz + interval '1 second' * ${MIDNIGHT_AT}::int`;
  return { midnightIntoTheTableSeconds: Number(first.toFixed(1)), kinds: [...rows] };
}

export async function midnight(lab: Lab) {
  await lab.sql`ALTER TABLE runs ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now()`;
  const results = {
    capacityPerSecond: CAPACITY,
    ordinaryPerSecond: ORDINARY,
    midnightJobs: MIDNIGHT,
    "all exact": await night(lab, 0),
    "90% may wait": await night(lab, 0.9),
  };
  await lab.sql`ALTER TABLE runs DROP COLUMN created_at`;
  return results;
}
