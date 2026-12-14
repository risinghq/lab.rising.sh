import type { SQL } from "bun";
import { queueOf } from "./messages";

/**
 * Makes the messages of the next customers. The progress is noted in the same
 * transaction, so a worker that takes over starts exactly behind the last one.
 * Returns false when everybody has a message.
 */
export function nextPart(sql: SQL, campaign: number, size = 1000): Promise<boolean> {
  return sql.begin(async (tx) => {
    const [{ reached, done }] = await tx`SELECT reached, done FROM campaigns WHERE id = ${campaign} FOR UPDATE`;
    if (done) return false;
    const last = await makeMessages(tx, campaign, reached, size);
    await tx`
      UPDATE campaigns SET reached = coalesce(${last}::int, reached), done = ${last === null} WHERE id = ${campaign}`;
    return last !== null;
  });
}

/** Messages for the customers behind `reached`. Returns the last of them, or null when there are none. */
export async function makeMessages(sql: SQL, campaign: number, reached: number, size: number): Promise<number | null> {
  const [{ last }] = await sql`
    WITH part AS (
      SELECT customer FROM addresses
      WHERE channel = 'mail' AND customer > ${reached} AND dead_at IS NULL
      ORDER BY customer LIMIT ${size}::int
    ), made AS (
      INSERT INTO messages (customer, kind, channel, queue, content)
      SELECT customer, 'newsletter', 'mail', ${queueOf("newsletter", "mail")}, jsonb_build_object('campaign', ${campaign}::int)
      FROM part ORDER BY customer
    )
    SELECT max(customer) AS last FROM part`;
  return last;
}
