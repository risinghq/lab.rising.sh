import { shares, type Shares } from "@lab/bench-kit/machine";
import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { RedisServer } from "@lab/bench-kit/redis-server";
import { SQL } from "bun";
import { mkdirSync } from "node:fs";
import type { PositionsOptions } from "../src/positions";
import type { Seconds } from "../src/rides";

const DATABASE = "rides";
const SCHEMA = new URL("../src/schema.sql", import.meta.url);
const DRIVERS_PER_KM2 = 20;

export const DRIVERS = Number(Bun.env.DRIVERS ?? 300_000);
/** Every driver's app sends its position this often. */
export const SEND_EVERY_MS = 4000;

export const MAP: PositionsOptions = {
  drivers: DRIVERS,
  sideMetres: Math.ceil(Math.sqrt(DRIVERS / DRIVERS_PER_KM2)) * 1000,
  cellMetres: 1000,
  oldMs: 15_000,
  reachMetres: 10_000,
};

/** The numbers of the question. */
export const SECONDS: Seconds = { offer: 14, turn: 3, search: 300 };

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
    // This process plays the phones of the riders and the drivers.
    Bun.spawnSync(["taskset", "-acp", cpus.load.join(","), String(process.pid)]);
    const sql = new SQL(postgres.url(DATABASE), { max: 64 });
    await sql.unsafe(await Bun.file(SCHEMA).text());
    return new Lab(cpus, postgres, redis, sql);
  }

  get url(): string {
    return this.postgres.url(DATABASE);
  }

  /** Every driver is free, and nobody asks for a ride. */
  async clear(): Promise<void> {
    await this.sql`TRUNCATE drivers, rides, offers RESTART IDENTITY`;
    await this.sql`INSERT INTO drivers (id) SELECT n FROM generate_series(0, ${DRIVERS - 1}::int) n`;
    await this.sql.unsafe("VACUUM ANALYZE drivers");
    await this.redis.client.send("FLUSHALL", []);
  }

  /** What must never be in the tables. Every number should be 0. */
  async faults() {
    const [row] = await this.sql`
      SELECT
        (SELECT count(*)::int FROM rides r JOIN drivers d ON d.id = r.driver
          WHERE r.state = 'accepted' AND (d.state <> 'busy' OR d.ride <> r.id)) AS "ridesWithoutTheirDriver",
        (SELECT count(*)::int FROM drivers d JOIN rides r ON r.id = d.ride
          WHERE d.state = 'busy' AND (r.state <> 'accepted' OR r.driver <> d.id)) AS "driversBusyForNothing",
        (SELECT count(*)::int FROM (SELECT driver FROM rides WHERE state = 'accepted'
          GROUP BY driver HAVING count(*) > 1) twice) AS "driversWithTwoRides",
        (SELECT count(*)::int FROM (SELECT ride FROM drivers WHERE state = 'offered' AND until > now()
          GROUP BY ride HAVING count(*) > 1) twice) AS "ridesWithTwoOffers",
        (SELECT count(*)::int FROM (SELECT ride FROM offers WHERE answer = 'yes'
          GROUP BY ride HAVING count(*) > 1) twice) AS "ridesWithTwoYes"`;
    return row;
  }

  async close(): Promise<void> {
    await this.sql.close();
    await this.redis.stop();
    await this.postgres.stop();
  }
}
