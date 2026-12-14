import type { SQL } from "bun";
import type { Channel } from "./provider";

export interface Ask {
  customer: number;
  kind: string;
  channel: Channel;
  content?: object;
  requestKey: string;
  /** Seconds after which nobody needs the message. */
  usefulFor?: number;
}

export interface Job {
  id: string;
  customer: number;
  kind: string;
  channel: Channel;
  count: number;
  tries: number;
  /** Read at the moment of taking, not at the moment of asking. */
  wanted: boolean;
  old: boolean;
  address: string | null;
}

/** Each kind waits in its own line, and each channel too. */
export const queueOf = (kind: string, channel: Channel) => `${kind} by ${channel}`;

/** Every change of a message. */
export class Messages {
  constructor(private readonly sql: SQL) {}

  /** Stores the message and its job. The same request again gets the same message. */
  async accept({ customer, kind, channel, content = {}, requestKey, usefulFor }: Ask, queue = queueOf(kind, channel)): Promise<string> {
    const [made] = await this.sql`
      INSERT INTO messages (customer, kind, channel, queue, content, request_key, ends_at)
      VALUES (${customer}, ${kind}, ${channel}, ${queue}, ${content}::jsonb, ${requestKey},
        now() + ${usefulFor ?? null}::float8 * interval '1 second')
      ON CONFLICT (request_key) DO NOTHING
      RETURNING id::text`;
    if (made) return made.id;
    const [known] = await this.sql`SELECT id::text FROM messages WHERE request_key = ${requestKey}`;
    return known.id;
  }

  /** The first like of a photo leaves at once. The next ones collect in one message for a while. */
  async like(owner: number, photo: string, collectSeconds: number): Promise<void> {
    await this.sql`
      INSERT INTO messages (customer, kind, channel, queue, content, about, collecting, due_at)
      SELECT ${owner}, 'like', 'text', ${queueOf("like", "text")}, '{}', ${photo}, true,
        now() + CASE WHEN EXISTS (
          SELECT FROM messages WHERE about = ${photo} AND made_at > now() - ${collectSeconds}::float8 * interval '1 second'
        ) THEN ${collectSeconds}::float8 ELSE 0 END * interval '1 second'
      ON CONFLICT (about) WHERE collecting AND state = 'waiting'
      DO UPDATE SET count = messages.count + 1`;
  }

  /**
   * Lends messages to a worker. If the worker dies, they are due again when the
   * loan ends. A lent message collects no more likes, because the worker has
   * already read the count.
   */
  take(queue: string, most: number, loanSeconds: number): Promise<Job[]> {
    return this.sql`
      UPDATE messages m
      SET due_at = now() + ${loanSeconds}::float8 * interval '1 second', tries = tries + 1, collecting = false
      WHERE id IN (
        SELECT id FROM messages
        WHERE state = 'waiting' AND queue = ${queue} AND due_at <= now()
        ORDER BY due_at LIMIT ${most}::int
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id::text, customer, kind, channel, count, tries,
        coalesce(ends_at < now(), false) AS old,
        coalesce((SELECT wanted FROM choices c WHERE c.customer = m.customer AND c.kind = m.kind), true) AS wanted,
        (SELECT address FROM addresses a
          WHERE a.channel = m.channel AND a.customer = m.customer AND dead_at IS NULL) AS address`;
  }

  async sent(id: string): Promise<void> {
    await this.sql`UPDATE messages SET state = 'sent' WHERE id = ${id}::bigint AND state = 'waiting'`;
  }

  async end(id: string, state: "dropped" | "failed", reason: string): Promise<void> {
    await this.sql`
      UPDATE messages SET state = ${state}::message_state, reason = ${reason} WHERE id = ${id}::bigint AND state = 'waiting'`;
  }

  async later(id: string, waitMs: number): Promise<void> {
    await this.sql`
      UPDATE messages SET due_at = now() + ${waitMs}::float8 * interval '1 millisecond'
      WHERE id = ${id}::bigint AND state = 'waiting'`;
  }

  async addressIsDead({ channel, customer }: Job): Promise<void> {
    await this.sql`UPDATE addresses SET dead_at = now() WHERE channel = ${channel} AND customer = ${customer}`;
  }
}
