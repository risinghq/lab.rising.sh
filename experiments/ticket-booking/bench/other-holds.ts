import type { SQL } from "bun";
import type { Bank } from "../src/bank";
import { Seats, type Hold } from "../src/seats";

const TAKEN = new Error("A seat is taken");

/** Takes one seat after the other, in the order in which the fan clicked them. */
export class ClickedSeats extends Seats {
  constructor(
    private readonly db: SQL,
    private readonly seconds = 600,
  ) {
    super(db, seconds);
  }

  override async hold(event: number, fan: number, seats: number[]): Promise<Hold> {
    try {
      const order = await this.db.begin(async (tx) => {
        const [{ id }] = await tx`
          INSERT INTO orders (event_id, fan_id, seat_ids, held_until)
          VALUES (${event}, ${fan}, ${tx.array(seats, "INT")}, now() + ${this.seconds}::float8 * interval '1 second')
          RETURNING id::int`;
        for (const seat of seats) {
          const taken = await tx`
            UPDATE seats SET state = 'held', order_id = ${id}, held_until = now() + ${this.seconds}::float8 * interval '1 second'
            WHERE event_id = ${event} AND seat_id = ${seat}
              AND (state = 'free' OR (state = 'held' AND held_until < now()))
            RETURNING seat_id`;
          if (!taken.length) throw TAKEN;
        }
        return id as number;
      });
      return { ok: true, order };
    } catch (error) {
      if (error === TAKEN) return { ok: false, reason: "taken", section: await this.sectionOf(event, seats[0]!) };
      throw error;
    }
  }
}

/** Does not wait for a seat that someone is taking at this moment. It counts as taken. */
export class SkippingSeats extends Seats {
  protected override readonly whenLocked = "SKIP LOCKED";
}

/** Counts the seats of the fan without making the fan's other tabs wait. */
export class UnlockedFan extends Seats {
  protected override async lockFan(): Promise<void> {}
}

/** Charges while the hold keeps running, and sells only when the hold is still there at the end. */
export async function payAgainstTheClock(sql: SQL, bank: Bank, order: number): Promise<"sold" | "over" | "refund"> {
  const [open] = await sql`SELECT id FROM orders WHERE id = ${order} AND state = 'holding' AND held_until > now()`;
  if (!open) return "over";
  await bank.charge(String(order), 100);
  const [{ seats }] = await sql`
    WITH sold AS (
      UPDATE orders SET state = 'sold' WHERE id = ${order} AND state = 'holding' AND held_until > now()
      RETURNING id, event_id, seat_ids
    ), taken AS (
      UPDATE seats SET state = 'sold', held_until = NULL FROM sold
      WHERE seats.event_id = sold.event_id AND seat_id = ANY (seat_ids) AND order_id = sold.id
      RETURNING seat_id
    )
    SELECT count(*)::int AS seats FROM taken`;
  return seats ? "sold" : "refund";
}
