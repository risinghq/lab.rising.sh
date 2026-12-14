import { shares, type Shares } from "@lab/bench-kit/machine";
import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { RedisServer } from "@lab/bench-kit/redis-server";
import { SQL } from "bun";
import { mkdirSync } from "node:fs";
import { idsOf, KINDS, OLD_MESSAGES, PEOPLE } from "./world";

const DATABASE = "chat";
const SCHEMA = new URL("../src/schema.sql", import.meta.url);

/** Postgres with everybody's conversations, and an empty Redis, on a third of the machine. */
export class Lab {
  private constructor(
    readonly cpus: Shares,
    readonly postgres: PostgresServer,
    readonly redis: RedisServer,
    readonly sql: SQL,
  ) {}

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
    const sql = new SQL(postgres.url(DATABASE), { max: 16 });
    await load(sql);
    return new Lab(cpus, postgres, redis, sql);
  }

  get addresses() {
    return { database: this.postgres.url(DATABASE), redis: this.redis.url };
  }

  async close(): Promise<void> {
    await this.sql.close();
    await this.redis.stop();
    await this.postgres.stop();
  }
}

async function load(sql: SQL): Promise<void> {
  await sql.unsafe(await Bun.file(SCHEMA).text());
  const [, last] = idsOf("bigGroup");
  await sql`
    INSERT INTO conversations
    SELECT n, ${OLD_MESSAGES}::int FROM generate_series(1, ${last}::int) n`;
  await sql`
    INSERT INTO members (conversation, person)
    SELECT n, person FROM (
      SELECT n, 1 + (n - 1) % ${PEOPLE}::int AS one, floor(random() * (${PEOPLE}::int - 1))::int AS away
      FROM generate_series(1, ${KINDS.pair.conversations}::int) n
    ) pairs, LATERAL (VALUES (one), (1 + (one + away) % ${PEOPLE}::int)) both_of_them(person)`;
  // Each step goes through everybody in another order, so the groups differ.
  for (const [i, step] of [7, 11, 13, 17].entries())
    await group(sql, idsOf("group")[0] + (i * PEOPLE) / 20, KINDS.group.members, step);
  await group(sql, idsOf("bigGroup")[0], KINDS.bigGroup.members, 19);
  await Promise.all(parts(last).map(([from, to]) => write(sql, from, to)));
  for (const table of ["conversations", "members", "messages"])
    await sql.unsafe(`VACUUM ANALYZE ${table}`);
  await sql`CHECKPOINT`;
}

/** Puts everybody into one group each, from this conversation on. */
const group = (sql: SQL, first: number, members: number, step: number) => sql`
  INSERT INTO members (conversation, person)
  SELECT ${first}::int + n / ${members}::int, 1 + (n::bigint * ${step}::int) % ${PEOPLE}::int
  FROM generate_series(0, ${PEOPLE - 1}::int) n`;

const write = (sql: SQL, from: number, to: number) => sql`
  INSERT INTO messages (conversation, number, sender, app_id, text)
  SELECT c, number, 1, gen_random_uuid(), repeat(md5(c::text), 6)
  FROM generate_series(${from}::int, ${to}::int) c, generate_series(1, ${OLD_MESSAGES}::int) number`;

function parts(total: number): [from: number, to: number][] {
  const each = Math.ceil(total / 8);
  return Array.from({ length: 8 }, (_, i) => [i * each + 1, Math.min(total, (i + 1) * each)]);
}
