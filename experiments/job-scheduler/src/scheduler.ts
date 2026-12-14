import type { SQL } from "bun";

/**
 * Starts up to `limit` jobs whose time has come, and returns how many it found.
 * The run and the next time are one statement, so a scheduler that dies has
 * done both or neither.
 */
export async function startDue(
  sql: SQL,
  exact: boolean,
  limit: number,
): Promise<number> {
  const [row] = await sql`
    WITH due AS MATERIALIZED (
      SELECT id, exact, first_at, every, zone, next_run, running FROM jobs
      WHERE exact = ${exact} AND next_run <= now()
      ORDER BY next_run LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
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
}

/** Gives up the machines that went silent. Their runs are free again. */
export async function dropSilent(sql: SQL): Promise<number> {
  const dropped = await sql`DELETE FROM workers WHERE alive_until < now()`;
  return dropped.count;
}
