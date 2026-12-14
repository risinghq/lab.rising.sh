import type { SQL } from "bun";
import type { Result } from "./company";

export interface Price {
  /** In the smallest unit of the currency: 4000 is 40 dollars, and 4,000 yen. */
  amount: number;
  currency: string;
}

export interface Payment extends Price {
  id: number;
  state: "started" | "unknown" | "paid" | "refused";
}

export interface WaitingPayment extends Payment {
  /** Seconds since the customer pressed the button. */
  age: number;
}

export interface Refund {
  id: number;
  paymentId: number;
  amount: number;
  state: "started" | "done";
}

/** The payments and the books. Every change of a state writes its entries in the same statement. */
export class Payments {
  constructor(
    private readonly sql: SQL,
    /** Seconds without a result before a worker takes a payment or a refund. */
    private readonly askAfter = 60,
  ) {}

  /** Writes the payment down before anybody is charged. `fresh` is false when the order has one already. */
  async start(order: number, requestKey: string, price: Price): Promise<{ payment: Payment; fresh: boolean }> {
    const { amount, currency } = price;
    for (;;) {
      const [made] = await this.sql`
        INSERT INTO payments (order_id, request_key, amount, currency, ask_at)
        VALUES (${order}, ${requestKey}, ${amount}, ${currency}, now() + ${this.askAfter}::float8 * interval '1 second')
        ON CONFLICT DO NOTHING
        RETURNING id::int, amount::int, currency, state`;
      if (made) return { payment: made, fresh: true };
      const [there] = await this.sql`
        SELECT id::int, amount::int, currency, state FROM payments
        WHERE request_key = ${requestKey} OR (order_id = ${order} AND state <> 'refused')
        ORDER BY request_key = ${requestKey} DESC LIMIT 1`;
      // The payment in the way can be refused between the two statements.
      if (there) return { payment: there, fresh: false };
    }
  }

  async state(id: number): Promise<Payment["state"] | null> {
    const [payment] = await this.sql`SELECT state FROM payments WHERE id = ${id}`;
    return payment?.state ?? null;
  }

  /** Nobody knows the result. A worker asks soon. */
  async unknown(id: number, askAgainAfter: number): Promise<void> {
    await this.sql`
      UPDATE payments SET state = 'unknown', ask_at = now() + ${askAgainAfter}::float8 * interval '1 second'
      WHERE id = ${id} AND state IN ('started', 'unknown')`;
  }

  /** Writes the result and its entries once, whoever brings it. False when there was a result already. */
  async settle(id: number, result: Result): Promise<boolean> {
    const moved = await this.sql`
      WITH moved AS (
        UPDATE payments SET state = ${result} WHERE id = ${id} AND state IN ('started', 'unknown')
        RETURNING id, order_id, amount, currency, state
      ), movement AS MATERIALIZED (
        SELECT nextval('movements') AS number, * FROM moved WHERE state = 'paid'
      ), written AS (
        INSERT INTO entries (movement, account, amount, currency, payment_id, reason)
        SELECT number, account, change, currency, id, 'paid'
        FROM movement, LATERAL (VALUES ('card company', amount), ('order ' || order_id, -amount)) line (account, change)
      )
      SELECT id FROM moved`;
    return moved.length > 0;
  }

  /** Writes a refund down, or returns null when more would go back than was paid. */
  refund(paymentId: number, requestKey: string, amount: number): Promise<Refund | null> {
    return this.sql.begin(async (tx) => {
      // Two refunds of one payment take turns here. Each one sees the sum that the other left.
      const [payment] = await tx`SELECT state, amount::int FROM payments WHERE id = ${paymentId} FOR UPDATE`;
      const [again] = await tx`
        SELECT id::int, payment_id::int AS "paymentId", amount::int, state FROM refunds WHERE request_key = ${requestKey}`;
      if (again) return again;
      const [{ returned }] = await tx`
        SELECT coalesce(sum(amount), 0)::int AS returned FROM refunds WHERE payment_id = ${paymentId}`;
      if (payment?.state !== "paid" || returned + amount > payment.amount) return null;
      const [refund] = await tx`
        INSERT INTO refunds (payment_id, request_key, amount, ask_at)
        VALUES (${paymentId}, ${requestKey}, ${amount}, now() + ${this.askAfter}::float8 * interval '1 second')
        RETURNING id::int, payment_id::int AS "paymentId", amount::int, state`;
      return refund;
    });
  }

  async refunded(id: number): Promise<void> {
    await this.sql`
      WITH done AS (
        UPDATE refunds SET state = 'done' WHERE id = ${id} AND state = 'started' RETURNING payment_id, amount
      ), movement AS MATERIALIZED (
        SELECT nextval('movements') AS number, order_id, currency, payment_id, done.amount
        FROM done JOIN payments ON payments.id = payment_id
      )
      INSERT INTO entries (movement, account, amount, currency, payment_id, reason)
      SELECT number, account, change, currency, payment_id, 'refund'
      FROM movement, LATERAL (VALUES ('card company', -amount), ('order ' || order_id, amount)) line (account, change)`;
  }

  /** Lends payments without a result to one worker. They come back by themselves if it dies. */
  async waiting(most: number, lendFor: number): Promise<WaitingPayment[]> {
    return this.sql`
      UPDATE payments SET ask_at = now() + ${lendFor}::float8 * interval '1 second'
      WHERE id IN (
        SELECT id FROM payments WHERE state IN ('started', 'unknown') AND ask_at <= now()
        ORDER BY ask_at LIMIT ${most} FOR UPDATE SKIP LOCKED
      )
      RETURNING id::int, amount::int, currency, state, extract(epoch FROM now() - started_at)::float8 AS age`;
  }

  async waitingRefunds(most: number, lendFor: number): Promise<Refund[]> {
    return this.sql`
      UPDATE refunds SET ask_at = now() + ${lendFor}::float8 * interval '1 second'
      WHERE id IN (
        SELECT id FROM refunds WHERE state = 'started' AND ask_at <= now()
        ORDER BY ask_at LIMIT ${most} FOR UPDATE SKIP LOCKED
      )
      RETURNING id::int, payment_id::int AS "paymentId", amount::int, state`;
  }
}
