import type { Lab } from "../lab";
import { startSchedulers, startWorkers, until } from "../processes";

const JOBS_DUE = 50_000;
const KILLS = 30;

/** Two schedulers, killed again and again while they start jobs. */
async function schedulersKilled(lab: Lab) {
  await lab.clear();
  await lab.makeDue(JOBS_DUE);
  const start = () => startSchedulers(lab, 2, { batch: 500, pauseMs: 50 });
  const due = async () =>
    (await lab.sql`SELECT count(*)::int AS left FROM jobs WHERE next_run <= now()`)[0].left as number;
  let kills = 0;
  while ((await due()) > 0 && kills < KILLS) {
    const pair = await start();
    await Bun.sleep(5 + ((kills * 37) % 60));
    await pair.stop();
    kills++;
  }
  const dueAfterKills = await due();
  const last = await start();
  await until(async () => (await due()) === 0, 60);
  await last.stop();
  const [row] = await lab.sql`SELECT count(*)::int AS runs, count(DISTINCT job_id)::int AS jobs FROM runs`;
  return { due: JOBS_DUE, pairsKilled: kills, dueAfterKills, runs: row.runs, jobsWithARun: row.jobs };
}

const SILENT_SECONDS = 6;

/** Three machines: one dies, one freezes for longer than it may be silent, one goes on. */
async function machinesLost(lab: Lab) {
  const { sql } = lab;
  const jobs = 600;
  await lab.clear();
  await sql`CREATE TABLE IF NOT EXISTS outputs (run_id bigint PRIMARY KEY, try integer NOT NULL, writes integer NOT NULL DEFAULT 1)`;
  await sql`TRUNCATE outputs`;
  await lab.makeDue(jobs);
  const schedulers = await startSchedulers(lab, 2, { batch: 1000, pauseMs: 200 });
  const start = () =>
    startWorkers(lab, 1, { slots: 200, jobMs: 4000, silentSeconds: SILENT_SECONDS, pauseMs: 100, writes: true });
  const machines = await Promise.all([start(), start(), start()]);
  const [dead, frozen] = machines;
  try {
    const held = async () => (await sql`SELECT count(*)::int AS held FROM runs WHERE worker IS NOT NULL`)[0].held;
    await until(async () => (await held()) === jobs, 20);
    const lostAt = Date.now();
    process.kill(dead!.pids[0]!, "SIGKILL");
    process.kill(frozen!.pids[0]!, "SIGSTOP");
    await until(async () => (await sql`SELECT count(*)::int AS again FROM runs WHERE try = 2`)[0].again === 400, 60);
    const restartedAfter = (Date.now() - lostAt) / 1000;
    // The frozen machine wakes up while others work on its runs.
    process.kill(frozen!.pids[0]!, "SIGCONT");
    await until(async () => (await sql`SELECT count(*)::int AS ended FROM runs WHERE ended_at IS NOT NULL`)[0].ended === jobs, 60);
    await Bun.sleep(5000);
    const tries = await sql`SELECT try, count(*)::int AS runs FROM runs GROUP BY try ORDER BY try`;
    const [outputs] = await sql`
      SELECT count(*)::int AS outputs, count(*) FILTER (WHERE o.try = r.try)::int AS "fromTheLastTry",
        count(*) FILTER (WHERE writes > 1)::int AS "writtenTwice"
      FROM outputs o JOIN runs r ON r.id = o.run_id`;
    return { jobs, silentSeconds: SILENT_SECONDS, allRestartedAfterSeconds: restartedAfter, tries: [...tries], ...outputs };
  } finally {
    await schedulers.stop();
    for (const machine of machines) await machine.stop();
    await sql`DROP TABLE outputs`;
  }
}

/** A job that takes longer than its step, with a scheduler that runs all the time. */
async function overlaps(lab: Lab) {
  const { sql } = lab;
  await lab.clear();
  await sql`UPDATE jobs SET every = '2 seconds', next_run = now() WHERE id <= 50`;
  const schedulers = await startSchedulers(lab, 2, { batch: 100, pauseMs: 50 });
  const workers = await startWorkers(lab, 2, { slots: 200, jobMs: 5000, silentSeconds: 60, pauseMs: 50, writes: false });
  await Bun.sleep(30_000);
  await schedulers.stop();
  await workers.stop();
  const [row] = await sql`
    SELECT max(open)::int AS "mostOpenRunsOfAJob", max(runs)::int AS "mostRunsOfAJob", min(runs)::int AS "fewestRunsOfAJob"
    FROM (SELECT job_id, count(*) AS runs, count(*) FILTER (WHERE ended_at IS NULL) AS open FROM runs GROUP BY job_id) r`;
  const [{ together }] = await sql`
    SELECT count(*)::int AS together FROM runs a JOIN runs b ON a.job_id = b.job_id AND a.id < b.id
    WHERE b.started_at < coalesce(a.ended_at, now())`;
  await sql`UPDATE jobs SET every = '1 day' WHERE id <= 50`;
  return { jobs: 50, seconds: 30, everySeconds: 2, jobSeconds: 5, ...row, runsAtTheSameTime: together };
}

export async function failures(lab: Lab) {
  return {
    schedulersKilled: await schedulersKilled(lab),
    machinesLost: await machinesLost(lab),
    overlaps: await overlaps(lab),
  };
}
