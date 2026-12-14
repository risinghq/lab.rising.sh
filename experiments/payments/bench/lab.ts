import { shares, type Shares } from "@lab/bench-kit/machine";
import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { SQL } from "bun";
import { mkdirSync } from "node:fs";

const DATABASE = "payments";
const SCHEMA = new URL("../src/schema.sql", import.meta.url);

export class Lab {
  private constructor(
    readonly cpus: Shares,
    readonly postgres: PostgresServer,
    readonly sql: SQL,
  ) {}

  static async open(directory: string): Promise<Lab> {
    mkdirSync(directory, { recursive: true });
    const cpus = shares();
    const postgres = await PostgresServer.start({
      directory: `${directory}/postgres`,
      cpus: cpus.postgres,
      config: {
        shared_buffers: Bun.env.SHARED_BUFFERS ?? "8GB",
        max_wal_size: "32GB",
        checkpoint_timeout: "15min",
        max_connections: 400,
        random_page_cost: 1.1,
        // Only for a trial on a machine with a slow disk.
        fsync: Bun.env.FSYNC ?? "on",
      },
    });
    await postgres.query("postgres", (sql) => sql.unsafe(`CREATE DATABASE ${DATABASE}`));
    const sql = new SQL(postgres.url(DATABASE), { max: 64 });
    await sql.unsafe(await Bun.file(SCHEMA).text());
    return new Lab(cpus, postgres, sql);
  }

  get url(): string {
    return this.postgres.url(DATABASE);
  }

  async clear(): Promise<void> {
    await this.sql`TRUNCATE payments, refunds, events, entries RESTART IDENTITY`;
  }

  async count(query: PromiseLike<{ n: number }[]>): Promise<number> {
    return (await query)[0]!.n;
  }

  async close(): Promise<void> {
    await this.sql.close();
    await this.postgres.stop();
  }
}
