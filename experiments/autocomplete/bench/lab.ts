import { shares, type Shares } from "@lab/bench-kit/machine";
import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { cpuTimeUs, family } from "@lab/bench-kit/usage";
import { SQL } from "bun";
import { mkdirSync } from "node:fs";
import { buildSuggestions } from "../src/build";
import { DAY, HOURS, LEAST_SEEN, NOW } from "./settings";
import { hourRows } from "./views";

const DATABASE = "lab";
const SCHEMA = new URL("../src/schema.sql", import.meta.url);
/** The label of the "now" hour among the loaded rows; the day's hours are 0 to 23. */
export const NOW_LABEL = 99;

export class Lab {
  private filled = false;
  private built = false;

  private constructor(
    readonly directory: string,
    readonly cpus: Shares,
    readonly postgres: PostgresServer,
    readonly sql: SQL,
  ) {}

  static async open(directory: string): Promise<Lab> {
    mkdirSync(`${directory}/views`, { recursive: true });
    const cpus = shares();
    const postgres = await PostgresServer.start({
      directory: `${directory}/postgres`,
      cpus: cpus.postgres,
      config: {
        shared_buffers: Bun.env.SHARED_BUFFERS ?? "8GB",
        work_mem: Bun.env.WORK_MEM ?? "1GB",
        maintenance_work_mem: "2GB",
        max_wal_size: "32GB",
        max_connections: 200,
        random_page_cost: 1.1,
        // Each query runs on one core, so a time is the cost of one request.
        max_parallel_workers_per_gather: 0,
        max_parallel_maintenance_workers: 0,
      },
    });
    await postgres.query("postgres", (sql) => sql.unsafe(`CREATE DATABASE ${DATABASE}`));
    // This process plays the servers that ask the database.
    Bun.spawnSync(["taskset", "-acp", [...cpus.app, ...cpus.load].join(","), String(process.pid)]);
    return new Lab(directory, cpus, postgres, new SQL(postgres.url(DATABASE), { max: 64 }));
  }

  /** Processor time Postgres has used so far, in microseconds. */
  postgresCpuUs(): number {
    return cpuTimeUs(family(this.postgres.pid));
  }

  /** The day's searches, loaded again from the files. */
  async fill() {
    await this.sql.unsafe("DROP TABLE IF EXISTS views, searches, suggestions, risers");
    await this.sql.unsafe(await Bun.file(SCHEMA).text());
    const started = performance.now();
    const hours = Array.from({ length: HOURS }, (_, h) => `${DAY}T${String(h).padStart(2, "0")}`);
    for (const [label, hour] of [...hours.entries(), [NOW_LABEL, NOW] as const]) {
      const rows = await hourRows(`${this.directory}/views`, hour, label);
      await this.sql.unsafe(`COPY views (hour, q, n) FROM '${rows}'`);
    }
    const readMs = performance.now() - started;
    await this.sql`
      INSERT INTO searches SELECT q, sum(n) FROM views WHERE hour < ${NOW_LABEL}
      GROUP BY q HAVING sum(n) >= ${LEAST_SEEN}`;
    await this.sql.unsafe("VACUUM ANALYZE views, searches");
    const [day] = await this.sql`
      SELECT count(DISTINCT q)::bigint AS "seenSearches", sum(n)::bigint AS "views"
      FROM views WHERE hour < ${NOW_LABEL}`;
    const [kept] = await this.sql`
      SELECT count(*)::bigint AS "keptSearches", sum(n)::bigint AS "keptViews",
        pg_table_size('searches')::bigint AS "tableBytes",
        pg_relation_size('searches_pkey')::bigint AS "indexBytes"
      FROM searches`;
    this.filled = true;
    this.built = false;
    return { hours: HOURS, leastSeen: LEAST_SEEN, readSeconds: seconds(readMs), ...numbers(day), ...numbers(kept) };
  }

  async ensureFilled(): Promise<void> {
    if (!this.filled) await this.fill();
  }

  /** The nightly lists, made again from the day's searches. */
  async build() {
    await this.ensureFilled();
    const started = performance.now();
    await buildSuggestions(this.sql);
    const ms = performance.now() - started;
    const [row] = await this.sql`
      SELECT count(*)::bigint AS "lists", pg_total_relation_size('suggestions')::bigint AS "bytes"
      FROM suggestions`;
    this.built = true;
    return { seconds: seconds(ms), ...numbers(row) };
  }

  async ensureBuilt(): Promise<void> {
    if (!this.built) await this.build();
  }

  async close(): Promise<void> {
    await this.sql.close();
    await this.postgres.stop();
  }
}

export const seconds = (ms: number) => Number((ms / 1000).toFixed(1));
export const numbers = (row: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(row).map(([key, value]) => [key, Number(value)]));
export const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return Number(sorted[Math.floor(sorted.length / 2)]!.toFixed(3));
};
