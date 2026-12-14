import type { SQL } from "bun";
import { startDue } from "../../src/scheduler";
import { cost, rounded, warmUp } from "../cost";
import { type Lab, MIDNIGHT } from "../lab";

type Start = typeof startDue;

/** The same statement without SKIP LOCKED: a scheduler waits for the other one's jobs. */
const startDueWaiting: Start = async (sql: SQL, exact, limit) => {
  const [row] = await sql`
    WITH due AS MATERIALIZED (
      SELECT id, exact, first_at, every, zone, next_run, running FROM jobs
      WHERE exact = ${exact} AND next_run <= now()
      ORDER BY next_run LIMIT ${limit}
      FOR UPDATE
    ), started AS (
      INSERT INTO runs (job_id, exact, planned_at)
      SELECT id, exact, next_run FROM due WHERE NOT running
    ), planned AS (
      UPDATE jobs SET
        next_run = next_time(due.first_at, due.every, due.zone, now()),
        running = due.every IS NOT NULL,
        again = due.running
      FROM due WHERE jobs.id = due.id
    )
    SELECT count(*)::int AS found FROM due`;
  return row.found;
};

/** How fast schedulers start jobs that are all due at once. */
async function drain(lab: Lab, start: Start, schedulers: number, batch: number, jobs: number) {
  await lab.clear();
  await lab.makeDue(jobs);
  await warmUp(lab, schedulers);
  let left = jobs;
  let empty = 0;
  const scheduler = async () => {
    while (left > 0) {
      const found = await start(lab.sql, true, batch);
      left -= found;
      if (!found) empty++;
    }
  };
  const used = await cost(lab, () =>
    Promise.all(Array.from({ length: schedulers }, scheduler)),
  );
  const [{ runs }] = await lab.sql`SELECT count(*)::int AS runs FROM runs`;
  return { jobs, runs, perSecond: rounded(jobs / used.seconds), emptyRounds: empty, ...used };
}

export async function starts(lab: Lab) {
  const few = Math.min(20_000, MIDNIGHT);
  return {
    "1 scheduler, 1 job": await drain(lab, startDue, 1, 1, few),
    "1 scheduler, 10 jobs": await drain(lab, startDue, 1, 10, few),
    "1 scheduler, 100 jobs": await drain(lab, startDue, 1, 100, MIDNIGHT),
    "1 scheduler, 1000 jobs": await drain(lab, startDue, 1, 1000, MIDNIGHT),
    "2 schedulers, 1000 jobs": await drain(lab, startDue, 2, 1000, MIDNIGHT),
    "4 schedulers, 1000 jobs": await drain(lab, startDue, 4, 1000, MIDNIGHT),
    "2 schedulers that wait, 1000 jobs": await drain(lab, startDueWaiting, 2, 1000, MIDNIGHT),
  };
}
