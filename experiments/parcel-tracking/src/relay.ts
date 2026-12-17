/**
 * Sends what the outbox holds. It takes a batch, hides it from other relays for a lease,
 * pushes each message, and deletes the ones that went. A message that failed comes back
 * after the retry wait; one whose relay died comes back when its lease ends.
 */
import { SQL } from "bun";

const settings = JSON.parse(Bun.env.SETTINGS!) as {
  database: string;
  push: string;
  timeoutMs: number;
  batch: number;
  leaseSeconds: number;
  retrySeconds: number;
};
const sql = new SQL(settings.database, { max: 4 });
const IDLE_MS = 50;

interface Message {
  id: string;
  parcel_id: string;
  scanned_ms: string;
}

async function pushed(message: Message): Promise<boolean> {
  try {
    const answer = await fetch(settings.push, {
      method: "POST",
      body: JSON.stringify({ parcelId: Number(message.parcel_id), scannedMs: Number(message.scanned_ms) }),
      signal: AbortSignal.timeout(settings.timeoutMs),
    });
    return answer.ok;
  } catch {
    return false;
  }
}

async function sendBatch(): Promise<number> {
  const messages: Message[] = await sql`
    UPDATE outbox SET due_at = now() + make_interval(secs => ${settings.leaseSeconds})
    WHERE id IN (
      SELECT id FROM outbox WHERE due_at <= now() ORDER BY due_at
      LIMIT ${settings.batch} FOR UPDATE SKIP LOCKED
    )
    RETURNING id, parcel_id, scanned_ms`;
  if (!messages.length) return 0;
  const results = await Promise.all(messages.map(pushed));
  const sent = messages.filter((_, i) => results[i]).map(({ id }) => id);
  const failed = messages.filter((_, i) => !results[i]).map(({ id }) => id);
  if (sent.length) await sql`DELETE FROM outbox WHERE id = ANY(${sent}::bigint[])`;
  if (failed.length)
    await sql`
      UPDATE outbox SET due_at = now() + make_interval(secs => ${settings.retrySeconds})
      WHERE id = ANY(${failed}::bigint[])`;
  return messages.length;
}

process.send!("listening");
for (;;) if (!(await sendBatch())) await Bun.sleep(IDLE_MS);
