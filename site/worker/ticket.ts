import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env.ts";

/**
 * A value that works once and for a short time: the challenge of a passkey
 * prompt, or a link for another device. Its id is the secret.
 */
export class Ticket extends DurableObject<Env> {
  async issue(value: string, seconds: number): Promise<void> {
    const until = Date.now() + seconds * 1000;
    await this.ctx.storage.put("ticket", { value, until });
    await this.ctx.storage.setAlarm(until);
  }

  async take(): Promise<string | undefined> {
    const ticket = await this.ctx.storage.get<{ value: string; until: number }>("ticket");
    await this.ctx.storage.deleteAll();
    return ticket && ticket.until > Date.now() ? ticket.value : undefined;
  }

  override async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}

export async function issueTicket(env: Env, value: object, seconds: number): Promise<string> {
  const id = env.TICKET.newUniqueId();
  await env.TICKET.get(id).issue(JSON.stringify(value), seconds);
  return id.toString();
}

/** Undefined for a ticket that is used, expired or made up. */
export async function takeTicket<T>(env: Env, id: unknown): Promise<T | undefined> {
  let ticket;
  try {
    ticket = env.TICKET.get(env.TICKET.idFromString(String(id)));
  } catch {
    return undefined;
  }
  const value = await ticket.take();
  return value === undefined ? undefined : (JSON.parse(value) as T);
}
