import type { SQL, TransactionSQL } from "bun";
import type { Answer } from "./bank";
import { freeSeats, type OrderSeats } from "./seats";

interface Order extends OrderSeats {
  state: string;
}

/** What we know about each payment, and the seats that wait for it. */
export class Payments {
  constructor(private readonly sql: SQL) {}

  /** Stops the clock of the hold and writes down the key to charge. Null when the hold is over. */
  begin(order: number): Promise<string | null> {
    return this.sql.begin(async (tx) => {
      const [held] = await tx`
        UPDATE orders SET state = 'paying' WHERE id = ${order} AND state = 'holding' AND held_until > now()
        RETURNING id::int, event_id, seat_ids`;
      if (!held) return null;
      await tx`
        UPDATE seats SET state = 'paying', held_until = NULL
        WHERE event_id = ${held.event_id} AND seat_id = ANY (${tx.array([...held.seat_ids], "INT")})
          AND order_id = ${order}`;
      const [{ key }] = await tx`
        INSERT INTO payments (key, order_id)
        SELECT ${order}::bigint || ':' || count(*) + 1, ${order}::bigint FROM payments WHERE order_id = ${order}
        RETURNING key`;
      return key;
    });
  }

  /** Writes down the bank's answer once. The same answer again changes nothing. */
  async settle(key: string, answer: Answer): Promise<void> {
    await this.sql.begin(async (tx) => {
      const order = await lockOrder(tx, key);
      const first = await tx`UPDATE payments SET answer = ${answer} WHERE key = ${key} AND answer IS NULL RETURNING key`;
      if (!first.length) return;
      if (answer === "yes") await (order.state === "paying" ? sell(tx, order) : owe(tx, order, key));
      else if (order.state === "paying") await putBack(tx, order);
    });
  }

  /** Opens the seats although the bank has not answered. Its answer may still come, and a yes is paid back. */
  async giveUp(key: string): Promise<void> {
    await this.sql.begin(async (tx) => {
      const order = await lockOrder(tx, key);
      if (order.state !== "paying") return;
      await tx`UPDATE orders SET state = 'released' WHERE id = ${order.id}`;
      await freeSeats(tx, order);
    });
  }

  /** Payments that have no answer after this many seconds, the oldest first. */
  async unanswered(seconds: number): Promise<{ key: string; age: number }[]> {
    return this.sql`
      SELECT key, extract(epoch FROM now() - asked_at)::float8 AS age FROM payments
      WHERE answer IS NULL AND asked_at < now() - ${seconds}::float8 * interval '1 second'
      ORDER BY asked_at`;
  }

  async refundsOwed(): Promise<{ key: string }[]> {
    return this.sql`SELECT key FROM payments WHERE refund = 'owed' ORDER BY asked_at`;
  }

  async refunded(key: string): Promise<void> {
    await this.sql`UPDATE payments SET refund = 'done' WHERE key = ${key}`;
  }
}

async function lockOrder(tx: TransactionSQL, key: string): Promise<Order> {
  const [order] = await tx`
    SELECT id::int, event_id, seat_ids, state FROM orders
    WHERE id = (SELECT order_id FROM payments WHERE key = ${key}) FOR UPDATE`;
  return order;
}

async function sell(tx: TransactionSQL, { id, event_id, seat_ids }: Order) {
  await tx`
    UPDATE seats SET state = 'sold'
    WHERE event_id = ${event_id} AND seat_id = ANY (${tx.array([...seat_ids], "INT")}) AND order_id = ${id}`;
  await tx`UPDATE orders SET state = 'sold' WHERE id = ${id}`;
  await tx`INSERT INTO outbox (order_id, kind) VALUES (${id}, 'tickets')`;
}

/** The seats went to someone else before the money arrived. */
async function owe(tx: TransactionSQL, { id }: Order, key: string) {
  await tx`UPDATE payments SET refund = 'owed' WHERE key = ${key}`;
  await tx`UPDATE orders SET state = 'refunded' WHERE id = ${id}`;
  await tx`INSERT INTO outbox (order_id, kind) VALUES (${id}, 'refund')`;
}

/** The fan may try another card until the end that the hold had before. */
async function putBack(tx: TransactionSQL, { id, event_id, seat_ids }: Order) {
  await tx`
    UPDATE seats SET state = 'held', held_until = (SELECT held_until FROM orders WHERE id = ${id})
    WHERE event_id = ${event_id} AND seat_id = ANY (${tx.array([...seat_ids], "INT")}) AND order_id = ${id}`;
  await tx`UPDATE orders SET state = 'holding' WHERE id = ${id}`;
}
