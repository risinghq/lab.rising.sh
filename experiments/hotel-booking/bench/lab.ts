import { shares, type Shares } from "@lab/bench-kit/machine";
import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { SQL } from "bun";
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { FIRST_DAY } from "../src/booking";
import { CITIES, CONTENDED, HOTEL_BOOKINGS, HOTELS_PER_CITY, NIGHTS, ROOM_TYPES_PER_HOTEL } from "./settings";

const DATABASE = "hotels";
const SCHEMA = new URL("../src/schema.sql", import.meta.url);
const DOWNLOAD_ATTEMPTS = 3;

/** A primary on its own share of the machine, and a streaming copy of it on the app share. */
export class Lab {
  private constructor(
    readonly directory: string,
    readonly cpus: Shares,
    readonly primary: PostgresServer,
    readonly copy: PostgresServer,
    readonly sql: SQL,
  ) {}

  static async open(directory: string): Promise<Lab> {
    mkdirSync(directory, { recursive: true });
    const cpus = shares();
    const config = {
      shared_buffers: Bun.env.SHARED_BUFFERS ?? "4GB",
      max_wal_size: "16GB",
      max_connections: 300,
      random_page_cost: 1.1,
      fsync: Bun.env.FSYNC ?? "on",
    };
    const primary = await PostgresServer.start({ directory: `${directory}/primary`, cpus: cpus.postgres, config });
    await primary.query("postgres", (sql) => sql.unsafe(`CREATE DATABASE ${DATABASE}`));
    const sql = new SQL(primary.url(DATABASE), { max: 16 });
    await sql.unsafe(await Bun.file(SCHEMA).text());
    await fill(sql);
    const copy = await PostgresServer.start({
      directory: `${directory}/copy`,
      port: primary.port + 1,
      cpus: cpus.app,
      config,
      copyOf: primary,
    });
    return new Lab(directory, cpus, primary, copy, sql);
  }

  get primaryUrl(): string {
    return this.primary.url(DATABASE);
  }

  get copyUrl(): string {
    return this.copy.url(DATABASE);
  }

  /** Every room of the contended kind free again for its first nights, and its bookings gone. */
  async clearContended(): Promise<void> {
    const { roomType, rooms, nights } = CONTENDED;
    await this.sql`DELETE FROM bookings WHERE room_type_id = ${roomType}`;
    await this.sql`
      UPDATE inventory SET rooms = ${rooms}, sold = 0
      WHERE room_type_id = ${roomType} AND night < ${FIRST_DAY}::date + ${nights}::int`;
  }

  /** Rooms of the contended kind sold beyond the rooms there are, summed over its nights. */
  async oversold(): Promise<{ oversold: number; roomNightsSold: number; roomNightsBooked: number }> {
    const [counts] = await this.sql`
      SELECT
        (SELECT coalesce(sum(greatest(0, sold - rooms)), 0)::int FROM inventory WHERE room_type_id = ${CONTENDED.roomType}) AS oversold,
        (SELECT coalesce(sum(sold), 0)::int FROM inventory WHERE room_type_id = ${CONTENDED.roomType}) AS "roomNightsSold",
        (SELECT coalesce(sum(nights), 0)::int FROM bookings WHERE room_type_id = ${CONTENDED.roomType}) AS "roomNightsBooked"`;
    return counts;
  }

  /** The guard against overselling, on or off. Turned on, it holds for new writes only. */
  async checkSold(on: boolean): Promise<void> {
    await this.sql`ALTER TABLE inventory DROP CONSTRAINT IF EXISTS not_oversold`;
    if (on) await this.sql`ALTER TABLE inventory ADD CONSTRAINT not_oversold CHECK (sold <= rooms) NOT VALID`;
  }

  /** The CSV of hotel bookings, kept so a second run reads it from disk. */
  async hotelBookings(): Promise<string> {
    const file = `${this.directory}/hotels.csv`;
    if (existsSync(file)) return Bun.file(file).text();
    for (let attempt = 1; attempt <= DOWNLOAD_ATTEMPTS; attempt++) {
      console.log(`downloading ${HOTEL_BOOKINGS}, attempt ${attempt}`);
      const curl = Bun.spawn(["curl", "-s", "--fail", "-A", "lab-bench/1.0", "-o", `${file}.part`, HOTEL_BOOKINGS], {
        stderr: "inherit",
      });
      if ((await curl.exited) === 0) {
        renameSync(`${file}.part`, file);
        return Bun.file(file).text();
      }
    }
    throw new Error(`${HOTEL_BOOKINGS} failed ${DOWNLOAD_ATTEMPTS} times`);
  }

  async close(): Promise<void> {
    await this.sql.close();
    await this.copy.stop();
    await this.primary.stop();
  }
}

/** Hotels in every city, and a year of nights for each kind of room, with up to 9 rooms left. */
async function fill(sql: SQL): Promise<void> {
  const hotels = CITIES * HOTELS_PER_CITY;
  await sql`INSERT INTO hotels SELECT id, (id - 1) / ${HOTELS_PER_CITY}::int FROM generate_series(1, ${hotels}::int) id`;
  await sql`
    INSERT INTO room_types
    SELECT id, (id - 1) / ${ROOM_TYPES_PER_HOTEL}::int + 1, 5 + floor(random() * 36)::int
    FROM generate_series(1, ${hotels * ROOM_TYPES_PER_HOTEL}::int) id`;
  await sql`
    INSERT INTO inventory (room_type_id, night, rooms, sold, price)
    SELECT r.id, ${FIRST_DAY}::date + n, r.rooms, greatest(0, r.rooms - floor(random() * 10)::int),
      80 + (r.hotel_id * 37) % 200 + (r.id % ${ROOM_TYPES_PER_HOTEL}::int) * 40 + floor(random() * 30)::int
    FROM room_types r, generate_series(0, ${NIGHTS - 1}::int) n`;
  await sql`VACUUM ANALYZE`;
}
