import { shares, type Shares } from "@lab/bench-kit/machine";
import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { seeded } from "@lab/bench-kit/random";
import { cpuTimeUs, family } from "@lab/bench-kit/usage";
import { SQL } from "bun";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { newId } from "../src/id";
import { corpus } from "./corpus";
import { DAY_SECONDS, LIFETIMES, MAX_BYTES, MEAN_BYTES, OWNERS, PASTES } from "./settings";

/** The body in the row, or only a pointer to a file in object storage. */
export type Store = "inline" | "pointer";
export const STORES: Store[] = ["inline", "pointer"];

const SCHEMA = new URL("../src/schema.sql", import.meta.url);
const REPOSITORY = fileURLToPath(new URL("../../../node_modules", import.meta.url));
const BATCH = 500;
const BATCHES_IN_FLIGHT = 8;
/** One row in this many is kept, to ask for later. */
const SAMPLE_EVERY = 100;

export interface Sample {
  id: string;
  owner: number;
}

export class Lab {
  private filled = false;
  readonly samples: Record<Store, Sample[]> = { inline: [], pointer: [] };
  private text = "";

  private constructor(
    readonly directory: string,
    readonly cpus: Shares,
    readonly postgres: PostgresServer,
    readonly sql: Record<Store, SQL>,
  ) {}

  static async open(directory: string): Promise<Lab> {
    mkdirSync(directory, { recursive: true });
    const cpus = shares();
    const postgres = await PostgresServer.start({
      directory: `${directory}/postgres`,
      cpus: cpus.postgres,
      config: {
        shared_buffers: Bun.env.SHARED_BUFFERS ?? "8GB",
        work_mem: "256MB",
        maintenance_work_mem: "2GB",
        max_wal_size: "64GB",
        max_connections: 300,
        random_page_cost: 1.1,
        // Each query runs on one core, so a time is the cost of one request.
        max_parallel_workers_per_gather: 0,
        max_parallel_maintenance_workers: 0,
        // The expiry run reports how long Postgres waited for the disk.
        track_io_timing: "on",
      },
    });
    for (const store of STORES) await postgres.query("postgres", (sql) => sql.unsafe(`CREATE DATABASE ${store}`));
    // This process makes the pastes and plays the readers.
    Bun.spawnSync(["taskset", "-acp", cpus.load.join(","), String(process.pid)]);
    const sql = { inline: new SQL(postgres.url("inline"), { max: 16 }), pointer: new SQL(postgres.url("pointer"), { max: 16 }) };
    return new Lab(directory, cpus, postgres, sql);
  }

  url(store: Store): string {
    return this.postgres.url(store);
  }

  /** Processor time Postgres has used so far, in microseconds. */
  postgresCpuUs(): number {
    return cpuTimeUs(family(this.postgres.pid));
  }

  /** A day of pastes in both databases, made again from nothing. */
  async fill() {
    this.text ||= corpus(REPOSITORY);
    const out: Record<string, object> = {};
    for (const store of STORES) out[store] = await this.fillOne(store);
    this.filled = true;
    return { pastes: PASTES, corpusBytes: this.text.length, ...out };
  }

  async ensureFilled(): Promise<void> {
    if (!this.filled) await this.fill();
  }

  /** The next run must fill again, because this one changed the rows. */
  spoil(): void {
    this.filled = false;
  }

  private async fillOne(store: Store) {
    const sql = this.sql[store];
    await sql.unsafe("DROP TABLE IF EXISTS pastes");
    await sql.unsafe(await Bun.file(SCHEMA).text());
    const samples: Sample[] = [];
    const now = Date.now();
    const started = performance.now();
    let next = 0;
    const worker = async () => {
      while (next < PASTES) {
        const from = next;
        next += BATCH;
        const rows = this.rows(from, Math.min(BATCH, PASTES - from), now, store === "inline");
        for (const row of rows) if (row.n % SAMPLE_EVERY === 0) samples.push({ id: row.id, owner: row.owner });
        await sql`INSERT INTO pastes ${sql(rows)}`;
      }
    };
    await Promise.all(Array.from({ length: BATCHES_IN_FLIGHT }, worker));
    const rowsSeconds = seconds(performance.now() - started);
    await sql.unsafe("VACUUM ANALYZE pastes");
    await sql.unsafe("CHECKPOINT");
    this.samples[store] = samples;
    return { rowsSeconds, ...(await sizes(sql)) };
  }

  /** The same pastes, by number, in both databases. Only the links differ. */
  private rows(from: number, count: number, now: number, withBody: boolean) {
    const random = seeded(from + 1);
    return Array.from({ length: count }, (_, i) => {
      const size = Math.max(1, Math.min(MAX_BYTES, Math.round(-Math.log(1 - random()) * MEAN_BYTES)));
      const offset = Math.floor(random() * (this.text.length - size));
      const created = now - random() * DAY_SECONDS * 1000;
      const lifetime = pick(random());
      return {
        id: newId(),
        n: from + i,
        owner: 1 + Math.floor(random() * OWNERS),
        created: new Date(created),
        expires: lifetime === null ? null : new Date(created + lifetime * 1000),
        size,
        body: withBody ? this.text.slice(offset, offset + size) : null,
      };
    });
  }

  async close(): Promise<void> {
    for (const store of STORES) await this.sql[store].close();
    await this.postgres.stop();
  }
}

/** What the table holds on disk, against the bytes people sent. */
export async function sizes(sql: SQL) {
  const [row] = await sql`
    SELECT count(*)::bigint AS pastes,
      sum(size)::bigint AS "sentBytes",
      coalesce(sum(pg_column_size(body)), 0)::bigint AS "storedBodyBytes",
      count(*) FILTER (WHERE pg_column_compression(body) IS NOT NULL)::bigint AS "compressedBodies",
      pg_relation_size('pastes')::bigint AS "heapBytes",
      coalesce(pg_total_relation_size((SELECT reltoastrelid FROM pg_class WHERE relname = 'pastes')), 0)::bigint AS "toastBytes",
      pg_indexes_size('pastes')::bigint AS "indexBytes",
      pg_database_size(current_database())::bigint AS "databaseBytes",
      current_setting('default_toast_compression') AS compression
    FROM pastes`;
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, key === "compression" ? value : Number(value)]));
}

function pick(draw: number): number | null {
  for (const [lifetime, share] of LIFETIMES) if ((draw -= share) < 0) return lifetime;
  return null;
}

export const seconds = (ms: number) => Number((ms / 1000).toFixed(2));
