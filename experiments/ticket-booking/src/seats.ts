import type { SQL, TransactionSQL } from "bun";

export const SEATS_PER_FAN = 8;

export type Hold =
  | { ok: true; order: number }
  | { ok: false; reason: "limit" }
  /** Someone was faster. The map of that section as it is now. */
  | { ok: false; reason: "taken"; section: SeatView[] };

export interface SeatView {
  seat: number;
  open: boolean;
}

/** Seats and holds in Postgres. */
export class Seats {
  protected readonly whenLocked: string = "";

  constructor(
    private readonly sql: SQL,
    private readonly holdSeconds = 600,
  ) {}

  /** Takes every seat asked for, or none. */
  async hold(event: number, fan: number, seats: number[]): Promise<Hold> {
    try {
      return { ok: true, order: await this.sql.begin((tx) => this.take(tx, event, fan, seats)) };
    } catch (error) {
      if (error === LIMIT) return { ok: false, reason: "limit" };
      if (error === TAKEN) return { ok: false, reason: "taken", section: await this.sectionOf(event, seats[0]!) };
      throw error;
    }
  }

  private async take(tx: TransactionSQL, event: number, fan: number, seats: number[]): Promise<number> {
    await this.lockFan(tx, event, fan);
    const [{ has }] = await tx`
      SELECT coalesce(sum(cardinality(seat_ids)), 0)::int AS has FROM orders
      WHERE event_id = ${event} AND fan_id = ${fan}
        AND (state IN ('paying', 'sold') OR (state = 'holding' AND held_until > now()))`;
    if (has + seats.length > SEATS_PER_FAN) throw LIMIT;

    const [{ id }] = await tx`
      INSERT INTO orders (event_id, fan_id, seat_ids, held_until)
      VALUES (${event}, ${fan}, ${tx.array(seats, "INT")}, now() + ${this.holdSeconds}::float8 * interval '1 second')
      RETURNING id::int`;
    // Everyone locks seats from the lowest number up, so two holds never wait for each other.
    const taken = await tx`
      WITH open_seat AS (
        SELECT seat_id FROM seats
        WHERE event_id = ${event} AND seat_id = ANY (${tx.array(seats, "INT")})
          AND (state = 'free' OR (state = 'held' AND held_until < now()))
        ORDER BY seat_id
        FOR UPDATE ${tx.unsafe(this.whenLocked)}
      )
      UPDATE seats SET state = 'held', order_id = ${id},
        held_until = now() + ${this.holdSeconds}::float8 * interval '1 second'
      FROM open_seat
      WHERE seats.event_id = ${event} AND seats.seat_id = open_seat.seat_id
      RETURNING seats.seat_id`;
    if (taken.length < seats.length) throw TAKEN;
    return id;
  }

  /** The second tab of the same fan waits here until the first has finished. */
  protected async lockFan(tx: TransactionSQL, event: number, fan: number): Promise<void> {
    await tx`
      INSERT INTO fans (event_id, fan_id) VALUES (${event}, ${fan})
      ON CONFLICT (event_id, fan_id) DO UPDATE SET holds = fans.holds + 1`;
  }

  /** The fan changed their mind. Only this order's seats go back. */
  async release(order: number): Promise<void> {
    await this.sql.begin(async (tx) => {
      const changed = await tx`
        UPDATE orders SET state = 'released' WHERE id = ${order} AND state = 'holding' RETURNING event_id, seat_ids`;
      if (changed.length) await freeSeats(tx, { id: order, ...changed[0] });
    });
  }

  /** The whole map, one letter a seat: `o` open, `x` not. */
  async map(event: number): Promise<string> {
    const [{ map }] = await this.sql`
      SELECT string_agg(CASE WHEN state = 'free' OR held_until < now() THEN 'o' ELSE 'x' END, '' ORDER BY seat_id) AS map
      FROM seats WHERE event_id = ${event}`;
    return map;
  }

  async sectionOf(event: number, seat: number): Promise<SeatView[]> {
    return this.sql`
      SELECT seat_id AS seat, (state = 'free' OR coalesce(held_until < now(), false)) AS open FROM seats
      WHERE event_id = ${event}
        AND section = (SELECT section FROM seats WHERE event_id = ${event} AND seat_id = ${seat})
      ORDER BY seat_id`;
  }

  /** Closes the orders whose hold ran out. Their seats are open already. */
  async sweep(): Promise<number> {
    const swept = await this.sql`
      UPDATE orders SET state = 'expired' WHERE state = 'holding' AND held_until < now() RETURNING id`;
    return swept.length;
  }
}

const LIMIT = new Error("The fan has as many seats as allowed");
const TAKEN = new Error("A seat is taken");

export interface OrderSeats {
  id: number;
  event_id: number;
  seat_ids: number[];
}

/** Opens the seats that this order still has. A seat whose hold ran out may belong to someone else. */
export async function freeSeats(tx: TransactionSQL, { id, event_id, seat_ids }: OrderSeats) {
  await tx`
    UPDATE seats SET state = 'free', order_id = NULL, held_until = NULL
    WHERE event_id = ${event_id} AND seat_id = ANY (${tx.array([...seat_ids], "INT")}) AND order_id = ${id}`;
}
