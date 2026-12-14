import { cost, rounded, warmUp } from "../cost";
import type { Lab } from "../lab";

const MACHINES = 240;
const RUNS_EACH = 500;
const AT_ONCE = 16;
const ROUNDS = 3;

/** Does the work for every item, with a few at a time. */
async function each(count: number, work: (item: number) => Promise<unknown>) {
  let next = 0;
  const line = async () => {
    while (next < count) await work(++next);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, line));
}

/** One round of "still working" for 120,000 runs, told in three ways. */
export async function reports(lab: Lab) {
  const { sql } = lab;
  await lab.clear();
  await sql`ALTER TABLE runs ADD COLUMN lent_until timestamptz`;
  await sql`CREATE INDEX runs_lent ON runs (lent_until) WHERE ended_at IS NULL`;
  await sql`INSERT INTO workers (alive_until) SELECT now() + interval '1 day' FROM generate_series(1, ${MACHINES}::int)`;
  await sql`
    INSERT INTO runs (job_id, exact, planned_at, try, worker, started_at, lent_until)
    SELECT n, true, now(), 1, n % ${MACHINES}::int + 1, now(), now() + interval '1 minute'
    FROM generate_series(1, ${MACHINES * RUNS_EACH}::int) n`;
  await sql`VACUUM ANALYZE runs`;
  await warmUp(lab, AT_ONCE);

  const until = sql`now() + interval '1 minute'`;
  const ways: Record<string, () => Promise<unknown>> = {
    "a write for each run": () =>
      each(MACHINES * RUNS_EACH, (id) => sql`UPDATE runs SET lent_until = ${until} WHERE id = ${id}`),
    "a statement for each machine's runs": () =>
      each(MACHINES, (id) => sql`UPDATE runs SET lent_until = ${until} WHERE worker = ${id}`),
    "a row for each machine": () =>
      each(MACHINES, (id) => sql`UPDATE workers SET alive_until = ${until} WHERE id = ${id}`),
  };
  const results: Record<string, unknown> = {};
  for (const [name, round] of Object.entries(ways)) {
    const used = await cost(lab, async () => {
      for (let n = 0; n < ROUNDS; n++) await round();
    });
    results[name] = {
      secondsARound: rounded(used.seconds / ROUNDS),
      cpuSecondsARound: rounded(used.cpuSeconds / ROUNDS),
      logMbARound: rounded(used.logMb / ROUNDS),
    };
    await sql`VACUUM runs`;
  }
  await sql`ALTER TABLE runs DROP COLUMN lent_until`;
  return { machines: MACHINES, runs: MACHINES * RUNS_EACH, ...results };
}
