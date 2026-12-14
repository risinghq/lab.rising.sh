import type { SQL, TransactionSQL } from "bun";
import type { Point } from "./positions";

/** A ride that this server has to find a driver for, until somebody else may take it. */
export interface Turn extends Point {
  ride: number;
  turn: number;
  waitedMs: number;
  alreadyAsked: number[];
}

export interface Seconds {
  /** An offer ends after this. The driver's phone shows two seconds less. */
  offer: number;
  /** A server that took a ride and makes no offer loses it after this. */
  turn: number;
  /** A ride with no driver after this ends. */
  search: number;
}

/**
 * The rides, the drivers and the offers. Every change locks the ride first and the driver second,
 * so that two of them never wait for each other.
 */
export class Rides {
  constructor(
    private readonly sql: SQL,
    private readonly seconds: Seconds,
  ) {}

  async ask(rider: number, { x, y }: Point): Promise<number> {
    const [{ id }] = await this.sql`INSERT INTO rides (rider, x, y) VALUES (${rider}, ${x}, ${y}) RETURNING id::float8 AS id`;
    return id;
  }

  /**
   * The rides that need a driver now: new ones, those whose offer ended, and those whose server
   * died. No server has to remember anything, because `look_at` is in the row.
   */
  async take(most: number): Promise<Turn[]> {
    await this.sql`
      UPDATE rides SET state = 'nobody'
      WHERE state = 'searching' AND look_at <= now() AND asked_at < now() - make_interval(secs => ${this.seconds.search})`;
    return this.sql`
      UPDATE rides SET turn = turn + 1, look_at = now() + make_interval(secs => ${this.seconds.turn})
      WHERE id IN (
        SELECT id FROM rides WHERE state = 'searching' AND look_at <= now()
        ORDER BY look_at LIMIT ${most} FOR UPDATE SKIP LOCKED)
      RETURNING id::float8 AS ride, turn, x, y,
        (extract(epoch FROM clock_timestamp() - asked_at) * 1000)::float8 AS "waitedMs",
        ARRAY(SELECT driver FROM offers WHERE offers.ride = rides.id) AS "alreadyAsked"`;
  }

  /** Offers the ride to one driver. False when the driver is not free, or the ride is not ours any more. */
  async offer({ ride, turn }: Pick<Turn, "ride" | "turn">, driver: number): Promise<boolean> {
    const { offer } = this.seconds;
    const made = await this.sql`
      WITH ours AS (
        SELECT id FROM rides WHERE id = ${ride} AND state = 'searching' AND turn = ${turn} FOR UPDATE
      ), taken AS (
        UPDATE drivers SET state = 'offered', ride = ours.id, until = now() + make_interval(secs => ${offer})
        FROM ours
        WHERE drivers.id = ${driver}
          AND (drivers.state = 'free' OR (drivers.state = 'offered' AND drivers.until <= now()))
        RETURNING drivers.id, drivers.ride, drivers.until
      ), noted AS (
        UPDATE rides SET driver = taken.id, look_at = taken.until FROM taken WHERE rides.id = taken.ride
      )
      INSERT INTO offers (ride, driver) SELECT ride, id FROM taken RETURNING driver`;
    return made.length === 1;
  }

  /** Nobody near was free. The ride is looked at again soon. */
  async lookAgain({ ride, turn }: Turn, afterMs: number): Promise<void> {
    await this.sql`
      UPDATE rides SET look_at = now() + make_interval(secs => ${afterMs / 1000})
      WHERE id = ${ride} AND turn = ${turn} AND state = 'searching'`;
  }

  /** The driver says yes. False when the offer has ended or the rider has cancelled. */
  accept(ride: number, driver: number): Promise<boolean> {
    return this.together(async (sql) => {
      const open = await sql`
        UPDATE rides SET state = 'accepted' WHERE id = ${ride} AND state = 'searching' AND driver = ${driver} RETURNING id`;
      return open.length === 1 && (await this.leaveOffer(sql, ride, driver, "busy"));
    }, ride, driver, "yes");
  }

  /** The driver says no, and the ride needs its next driver at once. */
  decline(ride: number, driver: number): Promise<boolean> {
    return this.together(async (sql) => {
      const open = await sql`
        UPDATE rides SET look_at = now() WHERE id = ${ride} AND state = 'searching' AND driver = ${driver} RETURNING id`;
      return open.length === 1 && (await this.leaveOffer(sql, ride, driver, "free"));
    }, ride, driver, "no");
  }

  /** The rider cancels. False when a driver was faster, and then the rider has a car. */
  async cancel(ride: number): Promise<boolean> {
    return this.sql.begin(async (sql) => {
      const [open] = await sql`
        UPDATE rides SET state = 'cancelled' WHERE id = ${ride} AND state = 'searching' RETURNING driver`;
      if (!open) return false;
      await sql`
        UPDATE drivers SET state = 'free', ride = NULL, until = NULL
        WHERE id = ${open.driver} AND ride = ${ride} AND state = 'offered'`;
      return true;
    });
  }

  async finish(ride: number, driver: number): Promise<void> {
    await this.sql.begin(async (sql) => {
      await sql`UPDATE rides SET state = 'done' WHERE id = ${ride} AND state = 'accepted'`;
      await sql`UPDATE drivers SET state = 'free', ride = NULL, until = NULL WHERE id = ${driver} AND ride = ${ride}`;
    });
  }

  /** The clock is read now, after any wait for the ride, and not when the transaction began. */
  private async leaveOffer(sql: TransactionSQL, ride: number, driver: number, state: "busy" | "free"): Promise<boolean> {
    const left = await sql`
      UPDATE drivers SET state = ${state}, until = NULL, ride = ${state === "busy" ? ride : null}
      WHERE id = ${driver} AND state = 'offered' AND ride = ${ride} AND until > clock_timestamp() RETURNING id`;
    return left.length === 1;
  }

  /** Both sides change, or none. */
  private async together(
    change: (sql: TransactionSQL) => Promise<boolean>,
    ride: number,
    driver: number,
    answer: "yes" | "no",
  ): Promise<boolean> {
    try {
      await this.sql.begin(async (sql) => {
        if (!(await change(sql))) throw new TooLate();
        await sql`UPDATE offers SET answer = ${answer} WHERE ride = ${ride} AND driver = ${driver}`;
      });
      return true;
    } catch (error) {
      if (error instanceof TooLate) return false;
      throw error;
    }
  }
}

/** Rolls the transaction back. */
class TooLate extends Error {}
