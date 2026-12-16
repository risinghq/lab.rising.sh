import { shares, type Shares } from "@lab/bench-kit/machine";
import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { RedisServer } from "@lab/bench-kit/redis-server";
import { cpuTimeUs, family } from "@lab/bench-kit/usage";
import { SQL } from "bun";
import { mkdirSync } from "node:fs";
import { BOARD, recordMany } from "../src/board";
import { SECOND_BITS } from "../src/score";
import { MEAN_POINTS, PLAYERS, SEASON_SECONDS } from "./settings";

const DATABASE = "lab";
const SCHEMA = new URL("../src/schema.sql", import.meta.url);
/** Players read from Postgres and added to Redis in one command. */
const BATCH = 20_000;
const BATCHES_IN_FLIGHT = 4;

export class Lab {
  private filled = false;
  private built = false;

  private constructor(
    readonly directory: string,
    readonly cpus: Shares & { redis: number[] },
    readonly postgres: PostgresServer,
    readonly redis: RedisServer,
    readonly sql: SQL,
  ) {}

  static async open(directory: string): Promise<Lab> {
    mkdirSync(directory, { recursive: true });
    const all = shares();
    // Redis runs its commands on one CPU. It gets its own, so the two do not mix.
    const [redisCpu, ...others] = all.postgres as [number, ...number[]];
    const cpus = { ...all, postgres: others.length ? others : [redisCpu], redis: [redisCpu] };
    const postgres = await PostgresServer.start({
      directory: `${directory}/postgres`,
      cpus: cpus.postgres,
      config: {
        shared_buffers: Bun.env.SHARED_BUFFERS ?? "8GB",
        work_mem: Bun.env.WORK_MEM ?? "2GB",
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
    const redis = await RedisServer.start(`${directory}/redis`, cpus.redis);
    // This process plays the game servers.
    Bun.spawnSync(["taskset", "-acp", cpus.load.join(","), String(process.pid)]);
    return new Lab(directory, cpus, postgres, redis, new SQL(postgres.url(DATABASE), { max: 16 }));
  }

  get redisUrl(): string {
    return this.redis.url;
  }

  /** CPUs that run the game servers that call Redis. */
  get clientCpus(): number[] {
    return [...this.cpus.app, ...this.cpus.load];
  }

  /** Processor time Redis has used so far, in microseconds. */
  redisCpuUs(): number {
    return cpuTimeUs(family(this.redis.pid));
  }

  /** Processor time Postgres has used so far, in microseconds. */
  postgresCpuUs(): number {
    return cpuTimeUs(family(this.postgres.pid));
  }

  /** Every player with a score, made again from nothing. */
  async fill() {
    await this.sql.unsafe("DROP TABLE IF EXISTS players, ranked");
    await this.sql.unsafe(await Bun.file(SCHEMA).text());
    const started = performance.now();
    await this.sql`SELECT setseed(0.25)`;
    await this.sql`
      INSERT INTO players (id, points, score)
      SELECT n, p, p::bigint * ${2 ** SECOND_BITS} + floor(random() * ${SEASON_SECONDS})::bigint
      FROM (SELECT n, floor(-ln(1 - random()) * ${MEAN_POINTS})::int AS p FROM generate_series(1, ${PLAYERS}::int) n) s`;
    const rowsMs = performance.now() - started;
    await this.sql.unsafe("CREATE INDEX players_score ON players (score)");
    const indexMs = performance.now() - started - rowsMs;
    await this.sql.unsafe("VACUUM ANALYZE players");
    const [sizes] = await this.sql`
      SELECT pg_table_size('players')::bigint AS "tableBytes",
        pg_relation_size('players_score')::bigint AS "scoreIndexBytes",
        pg_relation_size('players_pkey')::bigint AS "idIndexBytes",
        (SELECT count(DISTINCT points) FROM players)::int AS "distinctPoints",
        (SELECT max(points) FROM players)::int AS "maxPoints"`;
    this.filled = true;
    this.built = false;
    return { players: PLAYERS, rowsSeconds: seconds(rowsMs), indexSeconds: seconds(indexMs), ...numbers(sizes) };
  }

  async ensureFilled(): Promise<void> {
    if (!this.filled) await this.fill();
  }

  /** The board made again from the table, as after Redis lost it. */
  async build() {
    await this.ensureFilled();
    const client = this.redis.client;
    await client.send("FLUSHALL", []);
    const started = performance.now();
    let next = 1;
    const worker = async () => {
      while (next <= PLAYERS) {
        const from = next;
        next += BATCH;
        const rows = (await this.sql`
          SELECT id, score FROM players WHERE id >= ${from} AND id < ${from + BATCH}`) as { id: number; score: string }[];
        await recordMany(client, BOARD, rows.map(({ id, score }) => ({ id, score: Number(score) })));
      }
    };
    await Promise.all(Array.from({ length: BATCHES_IN_FLIGHT }, worker));
    const ms = performance.now() - started;
    const members = (await client.send("ZCARD", [BOARD])) as number;
    const info = (await client.send("INFO", ["memory"])) as string;
    const usedBytes = Number(/used_memory:(\d+)/.exec(info)![1]);
    this.built = true;
    return { members, seconds: seconds(ms), usedBytes, bytesPerPlayer: Math.round(usedBytes / members) };
  }

  async ensureBuilt(): Promise<void> {
    if (!this.built) await this.build();
  }

  async close(): Promise<void> {
    await this.sql.close();
    await this.redis.stop();
    await this.postgres.stop();
  }
}

const seconds = (ms: number) => Number((ms / 1000).toFixed(1));
const numbers = (row: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(row).map(([key, value]) => [key, Number(value)]));
