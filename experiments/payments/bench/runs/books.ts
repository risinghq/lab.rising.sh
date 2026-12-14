import type { SQL } from "bun";
import { Payments } from "../../src/payments";
import type { Lab } from "../lab";

const PAYMENTS = 1000;

/** Writes the result of one payment. `event` is null for the answer to our own call. */
type Book = (sql: SQL, id: number, event: string | null) => Promise<void>;

const WAYS: Record<string, Book> = {
  "a new event id is enough": async (sql, id, event) => {
    if (event) {
      const added = await sql`INSERT INTO events (id, payment_id, result) VALUES (${event}, ${id}, 'paid') ON CONFLICT DO NOTHING RETURNING id`;
      if (!added.length) return;
    }
    await sql`UPDATE payments SET state = 'paid' WHERE id = ${id}`;
    await writeEntries(sql, id);
  },
  "read the state, then write": async (sql, id) => {
    const [payment] = await sql`SELECT state FROM payments WHERE id = ${id}`;
    if (payment.state === "paid") return;
    await sql`UPDATE payments SET state = 'paid' WHERE id = ${id}`;
    await writeEntries(sql, id);
  },
  "write only if the state moves": async (sql, id) => void (await new Payments(sql).settle(id, "paid")),
};

const writeEntries = (sql: SQL, id: number) => sql`
  WITH movement AS MATERIALIZED (SELECT nextval('movements') AS number)
  INSERT INTO entries (movement, account, amount, currency, payment_id, reason)
  SELECT number, account, change, 'USD', ${id}, 'paid'
  FROM movement, (VALUES ('card company', 100), ('order', -100)) line (account, change)`;

/** The answer to our call and three copies of the event arrive at the same moment. */
export async function books(lab: Lab) {
  const payments = new Payments(lab.sql);
  const bookedTwice: Record<string, number> = {};
  for (const [name, book] of Object.entries(WAYS)) {
    await lab.clear();
    for (let from = 0; from < PAYMENTS; from += 10)
      await Promise.all(
        Array.from({ length: 10 }, async (_, i) => {
          const order = from + i + 1;
          const { payment } = await payments.start(order, `${order}`, { amount: 100, currency: "USD" });
          const event = `event ${payment.id}`;
          await Promise.all([null, event, event, event].map((which) => lab.sql.begin((tx) => book(tx, payment.id, which))));
        }),
      );
    bookedTwice[name] = await lab.count(lab.sql`
      SELECT count(*)::int AS n FROM (SELECT FROM entries GROUP BY payment_id HAVING count(*) > 2) twice`);
  }
  return { payments: PAYMENTS, bookedTwice, changedEntriesAreRefused: await refused(lab.sql`UPDATE entries SET amount = 0`), unevenMovementsAreRefused: await refused(uneven(lab.sql)) };
}

const uneven = (sql: SQL) => sql`
  INSERT INTO entries (movement, account, amount, currency, payment_id, reason)
  VALUES (nextval('movements'), 'card company', 100, 'USD', 1, 'paid')`;

const refused = (query: PromiseLike<unknown>) => Promise.resolve(query).then(() => false, () => true);
