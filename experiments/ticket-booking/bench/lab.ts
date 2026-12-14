import { shares, type Shares } from "@lab/bench-kit/machine";
import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { SQL } from "bun";
import { mkdirSync } from "node:fs";

export const EVENT = 1;
export const SEATS = 50_000;
/** Seats in one section of the map. */
export const SECTION = 250;

const DATABASE = "tickets";
const SCHEMA = new URL("../src/schema.sql", import.meta.url);

/** Postgres on a third of the machine, with one big event and a few hundred older ones. */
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
        autovacuum_naptime: "10s",
        // Only for a trial on a machine with a slow disk.
        fsync: Bun.env.FSYNC ?? "on",
      },
    });
    await postgres.query("postgres", (sql) => sql.unsafe(`CREATE DATABASE ${DATABASE}`));
    const sql = new SQL(postgres.url(DATABASE), { max: 64 });
    await sql.unsafe(await Bun.file(SCHEMA).text());
    await sql`
      INSERT INTO seats (event_id, seat_id, section)
      SELECT event, seat, (seat - 1) / ${SECTION}::int
      FROM generate_series(2, 100) event, generate_series(1, ${SEATS}::int) seat`;
    const lab = new Lab(cpus, postgres, sql);
    await lab.clear();
    return lab;
  }

  get url(): string {
    return this.postgres.url(DATABASE);
  }

  /** Puts every seat of the event back on sale and forgets the orders. */
  async clear(): Promise<void> {
    await this.sql`TRUNCATE outbox, payments, orders, fans RESTART IDENTITY`;
    await this.sql`DELETE FROM seats WHERE event_id = ${EVENT}`;
    await this.sql`
      INSERT INTO seats (event_id, seat_id, section)
      SELECT ${EVENT}::int, seat, (seat - 1) / ${SECTION}::int FROM generate_series(1, ${SEATS}::int) seat`;
    await this.sql`VACUUM ANALYZE seats`;
  }

  /** Seats that two open orders both believe they have. It must stay 0. */
  async soldTwice(): Promise<number> {
    const [{ seats }] = await this.sql`
      SELECT count(*)::int AS seats FROM (
        SELECT seat FROM orders, unnest(seat_ids) seat
        WHERE event_id = ${EVENT} AND (state IN ('paying', 'sold') OR (state = 'holding' AND held_until > now()))
        GROUP BY seat HAVING count(*) > 1
      ) twice`;
    return seats;
  }

  async close(): Promise<void> {
    await this.sql.close();
    await this.postgres.stop();
  }
}
