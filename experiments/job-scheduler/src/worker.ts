import type { SQL } from "bun";

export interface Run {
  id: string;
  job_id: string;
  /** Goes up each time the run is taken. Everything the job writes carries it. */
  try: number;
}

/** A worker machine. One row keeps all of its runs alive. */
export class Worker {
  private constructor(
    private readonly sql: SQL,
    private readonly seconds: number,
    readonly id: string,
  ) {}

  /** The machine is given up after this many seconds without a report. */
  static async join(sql: SQL, seconds: number): Promise<Worker> {
    const [row] = await sql`
      INSERT INTO workers (alive_until)
      VALUES (now() + ${seconds} * interval '1 second') RETURNING id`;
    return new Worker(sql, seconds, row.id);
  }

  /** False when the machine was given up. Its runs belong to others now. */
  async report(): Promise<boolean> {
    const kept = await this.sql`
      UPDATE workers SET alive_until = now() + ${this.seconds} * interval '1 second'
      WHERE id = ${this.id}`;
    return kept.count === 1;
  }

  /** Takes free runs, the exact ones first. Fails when the machine was given up. */
  async take(limit: number): Promise<Run[]> {
    const exact = await this.takeOf(true, limit);
    if (exact.length === limit) return exact;
    return [...exact, ...(await this.takeOf(false, limit - exact.length))];
  }

  /** False when the run is no longer this machine's. Nothing is written then. */
  async finish(run: Run, result: string): Promise<boolean> {
    const ended = await this.sql`
      WITH ended AS (
        UPDATE runs SET worker = NULL, ended_at = now(), result = ${result}
        WHERE id = ${run.id} AND worker = ${this.id} AND try = ${run.try}
        RETURNING job_id
      ), job AS (
        UPDATE jobs SET running = jobs.again, again = false
        FROM ended WHERE jobs.id = ended.job_id AND jobs.every IS NOT NULL
        RETURNING jobs.id, jobs.exact, old.again AS again
      ), waiting AS (
        INSERT INTO runs (job_id, exact, planned_at)
        SELECT id, exact, now() FROM job WHERE again
      )
      SELECT 1 FROM ended`;
    return ended.length === 1;
  }

  private takeOf(exact: boolean, limit: number): Promise<Run[]> {
    return this.sql`
      UPDATE runs SET worker = ${this.id}, try = try + 1, started_at = now()
      WHERE id = ANY (ARRAY(
        SELECT id FROM runs
        WHERE exact = ${exact} AND worker IS NULL AND ended_at IS NULL
        ORDER BY planned_at LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      ))
      RETURNING id, job_id, try`;
  }
}
