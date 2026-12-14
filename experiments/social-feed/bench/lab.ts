import { shares, type Shares } from "@lab/bench-kit/machine";
import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { RedisServer } from "@lab/bench-kit/redis-server";
import { type RedisClient, SQL } from "bun";
import { mkdirSync } from "node:fs";
import { App, type AppOptions } from "../src/app";
import { idAt, idsIn } from "../src/ids";

/** Everybody in the system, unless a trial asks for fewer. */
export const PEOPLE = Number(Bun.env.PEOPLE ?? 200_000);
/** The first people are famous, and the first of them is followed by everybody. */
export const FAMOUS = 100;
const FOLLOWS = 195;
const FOLLOWS_FAMOUS = 5;
const POSTS = PEOPLE * 50;
const FAMOUS_POSTS = 500;
const DAYS = 250;
const DAY_MS = 86_400_000;

const DATABASE = "feed";
const SCHEMA = new URL("../src/schema.sql", import.meta.url);

/** Postgres with the posts of 250 days, and an empty Redis, on a third of the machine. */
export class Lab {
  private constructor(
    readonly cpus: Shares,
    readonly postgres: PostgresServer,
    readonly redisServer: RedisServer,
    readonly sql: SQL,
  ) {}

  static async open(directory: string): Promise<Lab> {
    mkdirSync(directory, { recursive: true });
    const all = shares();
    // Redis runs its commands on one CPU. It gets its own, so the two do not mix.
    const [redisCpu, ...postgresCpus] = all.postgres as [number, ...number[]];
    const cpus = { ...all, postgres: postgresCpus.length ? postgresCpus : [redisCpu] };
    const postgres = await PostgresServer.start({
      directory: `${directory}/postgres`,
      cpus: cpus.postgres,
      config: {
        shared_buffers: Bun.env.SHARED_BUFFERS ?? "8GB",
        maintenance_work_mem: "1GB",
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
    const sql = new SQL(postgres.url(DATABASE), { max: 32 });
    await load(sql);
    return new Lab(cpus, postgres, redis, sql);
  }

  get redis(): RedisClient {
    return this.redisServer.client;
  }

  /** What a server of the feed needs to know. */
  get addresses(): Pick<AppOptions, "database" | "redis"> {
    return { database: this.postgres.url(DATABASE), redis: this.redisServer.url };
  }

  /** Forgets every list and the posts that still had to reach one. */
  async clear(): Promise<void> {
    await this.sql`TRUNCATE fan_out`;
    await this.redis.send("FLUSHALL", []);
  }

  /** Builds the list of these people, as their first visit would. */
  async buildLists(from = FAMOUS + 1, to = PEOPLE): Promise<number> {
    const app = await App.open({
      ...this.addresses,
      connections: 32,
      builds: { atOnce: 32, mayWait: Infinity },
    });
    const began = performance.now();
    let next = from;
    const visit = async () => {
      while (next <= to) await app.feed.page(next++);
    };
    await Promise.all(Array.from({ length: 64 }, visit));
    await app.close();
    return (performance.now() - began) / 1000;
  }

  async close(): Promise<void> {
    await this.sql.close();
    await this.redisServer.stop();
    await this.postgres.stop();
  }
}

async function load(sql: SQL): Promise<void> {
  await sql.unsafe(await Bun.file(SCHEMA).text());
  await sql`INSERT INTO people SELECT n, n <= ${FAMOUS} FROM generate_series(1, ${PEOPLE}::int) n`;
  await Promise.all(parts(PEOPLE).map(([from, to]) => follows(sql, from, to)));
  await sql`
    INSERT INTO follows SELECT n, 1 FROM generate_series(2, ${PEOPLE}::int) n
    ON CONFLICT DO NOTHING`;
  const total = POSTS + FAMOUS * FAMOUS_POSTS;
  await Promise.all(parts(total).map(([from, to]) => posts(sql, total, from, to)));
  for (const table of ["people", "follows", "posts"]) await sql.unsafe(`VACUUM ANALYZE ${table}`);
  await sql`CHECKPOINT`;
}

const follows = (sql: SQL, from: number, to: number) => sql`
  INSERT INTO follows
  SELECT * FROM (SELECT person, CASE WHEN n <= ${FOLLOWS_FAMOUS}::int
    THEN 1 + floor(random() * ${FAMOUS}::int)::int
    ELSE ${FAMOUS}::int + 1 + floor(random() * ${PEOPLE - FAMOUS}::int)::int END AS author
  FROM generate_series(${from}::int, ${to}::int) person,
    generate_series(1, ${FOLLOWS + FOLLOWS_FAMOUS}::int) n) pairs
  WHERE person <> author ON CONFLICT DO NOTHING`;

/** Evenly over the days, so every id is different and a later post has a higher one. */
const posts = (sql: SQL, total: number, from: number, to: number) => sql`
  INSERT INTO posts (id, author, text, in_lists_at)
  SELECT ${idAt(Date.now() - DAYS * DAY_MS)}::bigint + n * ${Math.floor(idsIn(DAYS * DAY_MS) / total)}::bigint,
    CASE WHEN random() < ${(FAMOUS * FAMOUS_POSTS) / total}::float8
      THEN 1 + floor(random() * ${FAMOUS}::int)::int
      ELSE ${FAMOUS}::int + 1 + floor(random() * ${PEOPLE - FAMOUS}::int)::int END,
    repeat(md5(n::text), 4), now()
  FROM generate_series(${from}::int, ${to}::int) n`;

function parts(total: number): [from: number, to: number][] {
  const each = Math.ceil(total / 8);
  return Array.from({ length: 8 }, (_, i) => [i * each + 1, Math.min(total, (i + 1) * each)]);
}
