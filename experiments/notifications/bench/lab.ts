import { shares, type Shares } from "@lab/bench-kit/machine";
import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { RedisServer } from "@lab/bench-kit/redis-server";
import { Servers } from "@lab/bench-kit/servers";
import { SQL } from "bun";
import { mkdirSync } from "node:fs";
import { Messages } from "../src/messages";
import type { Channel } from "../src/provider";
import { PATIENCE } from "../src/worker";
import type { ProviderServer } from "./provider";
import type { WorkerSettings } from "./run-worker";

const DATABASE = "notifications";
const SCHEMA = new URL("../src/schema.sql", import.meta.url);

/** Everybody has a mail address. */
export const CUSTOMERS = Number(Bun.env.CUSTOMERS ?? 3_000_000);
/** The first customers also have a phone. */
export const PHONES = Math.min(CUSTOMERS, 200_000);

export type Workers = Pick<WorkerSettings, "places" | "lines"> & Partial<WorkerSettings>;

export class Lab {
  readonly messages: Messages;

  private constructor(
    readonly cpus: Shares,
    readonly postgres: PostgresServer,
    readonly redis: RedisServer,
    readonly sql: SQL,
  ) {
    this.messages = new Messages(sql);
  }

  static async open(directory: string): Promise<Lab> {
    mkdirSync(directory, { recursive: true });
    const all = shares();
    // Redis runs its commands on one CPU. It gets its own, so the two do not mix.
    const [redisCpu, ...others] = all.postgres as [number, ...number[]];
    const cpus = { ...all, postgres: others.length ? others : [redisCpu] };
    const postgres = await PostgresServer.start({
      directory: `${directory}/postgres`,
      cpus: cpus.postgres,
      config: {
        shared_buffers: Bun.env.SHARED_BUFFERS ?? "8GB",
        max_wal_size: "32GB",
        checkpoint_timeout: "15min",
        max_connections: 400,
        random_page_cost: 1.1,
        autovacuum_naptime: "10s",
        // Only for a trial on a machine with a slow disk.
        fsync: Bun.env.FSYNC ?? "on",
      },
    });
    await postgres.query("postgres", (sql) => sql.unsafe(`CREATE DATABASE ${DATABASE}`));
    const redis = await RedisServer.start(`${directory}/redis`, [redisCpu]);
    // This process asks for the messages and plays the providers.
    Bun.spawnSync(["taskset", "-acp", cpus.load.join(","), String(process.pid)]);
    const sql = new SQL(postgres.url(DATABASE), { max: 32 });
    await load(sql);
    return new Lab(cpus, postgres, redis, sql);
  }

  /** No messages, and everybody as at the start. */
  async clear(): Promise<void> {
    await this.sql`TRUNCATE messages, campaigns`;
    await this.redis.client.send("FLUSHALL", []);
  }

  startWorkers(processes: number, providers: Record<Channel, ProviderServer>, workers: Workers): Promise<Servers> {
    const settings: WorkerSettings = {
      database: this.postgres.url(DATABASE),
      redis: this.redis.url,
      providers: { mail: providers.mail.url, text: providers.text.url },
      patience: PATIENCE,
      loanSeconds: 60,
      ...workers,
    };
    return Servers.start({
      main: new URL("run-worker.ts", import.meta.url),
      processes,
      cpus: this.cpus.app,
      settings,
    });
  }

  get url(): string {
    return this.postgres.url(DATABASE);
  }

  async waiting(): Promise<number> {
    const [{ n }] = await this.sql`SELECT count(*)::int AS n FROM messages WHERE state = 'waiting'`;
    return n;
  }

  async close(): Promise<void> {
    await this.sql.close();
    await this.redis.stop();
    await this.postgres.stop();
  }
}

async function load(sql: SQL): Promise<void> {
  await sql.unsafe(await Bun.file(SCHEMA).text());
  await sql`
    INSERT INTO addresses (channel, customer, address)
    SELECT 'mail', n, 'customer-' || n || '@mail.example' FROM generate_series(1, ${CUSTOMERS}::int) n`;
  await sql`
    INSERT INTO addresses (channel, customer, address)
    SELECT 'text', n, 'phone-' || n FROM generate_series(1, ${PHONES}::int) n`;
  // Every tenth customer does not want the newsletter.
  await sql`
    INSERT INTO choices SELECT n, 'newsletter', false FROM generate_series(10, ${CUSTOMERS}::int, 10) n`;
  await sql.unsafe("VACUUM ANALYZE addresses");
  await sql.unsafe("VACUUM ANALYZE choices");
  await sql`CHECKPOINT`;
}
