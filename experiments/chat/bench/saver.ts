/** Stores messages as fast as the database takes them. */
import { Histogram } from "@lab/bench-kit/histogram";
import { SQL } from "bun";
import { Messages } from "../src/messages";
import { serve } from "./crew";
import { idsOf, KINDS, type Kind } from "./world";

export interface SaveOrder {
  kind: Kind;
  /** All messages go to one conversation. */
  isOneConversation: boolean;
  seconds: number;
}

export interface Saved {
  saved: number;
  times: number[];
}

const { database, connections, of }: { database: string; connections: number; of: number } =
  JSON.parse(Bun.env.SETTINGS!);
const sql = new SQL(database, { max: connections / of });
const messages = new Messages(sql);

serve<SaveOrder, Saved>(async ({ kind, isOneConversation, seconds }) => {
  const [first, last] = idsOf(kind);
  const senders = new Map<number, number>();
  const times = new Histogram();
  const until = performance.now() + seconds * 1000;
  const save = async () => {
    while (performance.now() < until) {
      const conversation = isOneConversation
        ? first
        : first + Math.floor(Math.random() * KINDS[kind].conversations);
      if (conversation > last) continue;
      const sender = senders.get(conversation) ?? (await memberOf(conversation));
      senders.set(conversation, sender);
      const began = performance.now();
      const id = crypto.randomUUID();
      await messages.save({ conversation, sender, id, text: "lorem ipsum ".repeat(16) });
      times.add(performance.now() - began);
    }
  };
  await Promise.all(Array.from({ length: connections / of }, save));
  return { saved: times.count, times: times.buckets };
});

async function memberOf(conversation: number): Promise<number> {
  const [row] = await sql`SELECT person FROM members WHERE conversation = ${conversation} LIMIT 1`;
  return row.person;
}
