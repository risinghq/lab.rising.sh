import { shares, type Shares } from "@lab/bench-kit/machine";
import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { SQL } from "bun";
import { mkdirSync } from "node:fs";

/** 10 million jobs are 5 GB, which still fits in the memory of the bench machine. */
export const JOBS = Number(Bun.env.JOBS ?? 10_000_000);
/** How many jobs come due at midnight. */
export const MIDNIGHT = Math.min(400_000, JOBS / 5);

const DATABASE = "scheduler";
const SCHEMA = new URL("../src/schema.sql", import.meta.url);

/** A third of the machine for Postgres, filled with the jobs of every team. */
export class Lab {
  private constructor(
    readonly cpus: Shares,
    readonly postgres: PostgresServer,
    readonly sql: SQL,
    readonly loadSeconds: number,
  ) {}

  static async open(directory: string): Promise<Lab> {
    mkdirSync(directory, { recursive: true });
    const cpus = shares();
    const postgres = await PostgresServer.start({
      directory: `${directory}/postgres`,
      cpus: cpus.postgres,
      config: {
        shared_buffers: Bun.env.SHARED_BUFFERS ?? "8GB",
        maintenance_work_mem: "1GB",
        max_wal_size: "32GB",
        checkpoint_timeout: "15min",
        max_connections: 200,
        random_page_cost: 1.1,
        autovacuum_naptime: "10s",
        // Only for a trial on a machine with a slow disk.
        fsync: Bun.env.FSYNC ?? "on",
      },
    });
    await postgres.query("postgres", (sql) =>
      sql.unsafe(`CREATE DATABASE ${DATABASE}`),
    );
    const sql = new SQL(postgres.url(DATABASE), { max: 64 });
    const began = performance.now();
    await load(sql);
    return new Lab(
      cpus,
      postgres,
      sql,
      Math.round((performance.now() - began) / 1000),
    );
  }

  get url(): string {
    return this.postgres.url(DATABASE);
  }

  /** Empties the runs and the machines, and plans every job for a later day. */
  async clear(): Promise<void> {
    await this.sql`TRUNCATE runs, workers RESTART IDENTITY`;
    await this.sql`
      UPDATE jobs SET next_run = now() + interval '3 days', running = false, again = false
      WHERE next_run < now() + interval '1 day' OR next_run IS NULL`;
    await this.sql`UPDATE jobs SET running = false, again = false WHERE running`;
  }

  /** Makes this many jobs due now. They sit all over the table, as a day's jobs do. */
  async makeDue(count: number, exact = true): Promise<void> {
    const step = Math.floor(JOBS / count);
    await this.sql`
      UPDATE jobs SET next_run = now(), exact = ${exact}
      WHERE id = ANY (ARRAY(SELECT n * ${step}::bigint FROM generate_series(1, ${count}::int) n))`;
    await this.sql`VACUUM ANALYZE jobs`;
  }

  async close(): Promise<void> {
    await this.sql.close();
    await this.postgres.stop();
  }
}

/** About 500 bytes a job: most of it is the input that its task gets. */
async function load(sql: SQL): Promise<void> {
  await sql.unsafe(await Bun.file(SCHEMA).text());
  await sql.unsafe("DROP INDEX jobs_due");
  await sql.unsafe("ALTER TABLE jobs DROP CONSTRAINT jobs_pkey");
  const parts = 16;
  const each = Math.ceil(JOBS / parts);
  const insert = (part: number) => sql`
    INSERT INTO jobs (team_id, task, input, first_at, every, zone, next_run)
    SELECT (random() * 200000)::int, 'report.send',
      (SELECT string_agg(md5(n::text || part), '') FROM generate_series(1, 12) part),
      '2026-01-01 02:30', '1 day', 'America/Lima', now() + interval '3 days' * (1 + random())
    FROM generate_series(${part * each}::int + 1, ${Math.min(JOBS, (part + 1) * each)}::int) n`;
  await Promise.all(Array.from({ length: parts }, (_, part) => insert(part)));
  await sql`ALTER TABLE jobs ADD PRIMARY KEY (id)`;
  await sql`CREATE INDEX jobs_due ON jobs (exact, next_run) WHERE next_run IS NOT NULL`;
  await sql`VACUUM ANALYZE jobs`;
  await sql`CHECKPOINT`;
}
