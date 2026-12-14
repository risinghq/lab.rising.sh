import type { SQL } from "bun";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Result } from "./company";
import type { Payments } from "./payments";

export interface CompanyEvent {
  id: string;
  reference: string;
  result: Result;
}

export const sign = (secret: string, body: string) => createHmac("sha256", secret).update(body).digest("hex");

/** Takes the calls of the card company. It answers 200 only for what is stored. */
export async function receive(sql: SQL, secret: string, request: Request): Promise<Response> {
  const body = await request.text();
  const signature = request.headers.get("signature") ?? "";
  const expected = sign(secret, body);
  if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected)))
    return new Response(null, { status: 401 });
  const { id, reference, result } = JSON.parse(body) as CompanyEvent;
  await sql`
    INSERT INTO events (id, payment_id, result) VALUES (${id}, ${Number(reference)}, ${result}) ON CONFLICT DO NOTHING`;
  return new Response(null, { status: 200 });
}

/** Applies stored events, the oldest first. Returns how many it took. */
export async function applyEvents(sql: SQL, payments: Payments, most: number): Promise<number> {
  const events = await sql`
    SELECT id, payment_id::int AS "paymentId", result FROM events WHERE applied_at IS NULL ORDER BY received_at LIMIT ${most}`;
  // A crash between the two steps applies the event again, which `settle` ignores.
  await Promise.all(
    events.map(async ({ id, paymentId, result }: { id: string; paymentId: number; result: Result }) => {
      await payments.settle(paymentId, result);
      await sql`UPDATE events SET applied_at = now() WHERE id = ${id}`;
    }),
  );
  return events.length;
}
