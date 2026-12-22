import { DurableObject } from "cloudflare:workers";
import type { Identity } from "../../shared/account.ts";
import type { Env } from "../env.ts";
import { accountOf } from "./session.ts";

/**
 * Which account one identity opens. The account has the last word: a claim held
 * by an account that is deleted, or that no longer lists the identity, is free.
 */
export class Claim extends DurableObject<Env> {
  async holder(): Promise<string | undefined> {
    return this.ctx.storage.get<string>("holder");
  }

  /** False when the holder is no longer `from`, because another account was faster. */
  async pass(from: string | undefined, to: string): Promise<boolean> {
    if ((await this.holder()) !== from) return false;
    await this.ctx.storage.put("holder", to);
    return true;
  }
}

const claimOf = (env: Env, { provider, user }: Identity) =>
  env.CLAIM.get(env.CLAIM.idFromName(`${provider}:${user}`));

export interface Entry {
  id: string;
  token: string;
}

/** Signs in to the account that the identity opens. Undefined when there is none. */
export async function enterWith(env: Env, identity: Identity): Promise<Entry | undefined> {
  const id = await claimOf(env, identity).holder();
  const token = id && (await accountOf(env, id).enter(identity));
  return token ? { id, token } : undefined;
}

/** Signs in to the account of the identity, and makes one when there is none. */
export async function openWith(env: Env, identity: Identity): Promise<Entry | undefined> {
  const known = await enterWith(env, identity);
  if (known) return known;
  const id = env.ACCOUNT.newUniqueId().toString();
  const account = accountOf(env, id);
  const token = await account.openWith(identity);
  if (await claim(env, identity, id)) return { id, token };
  await account.remove(token);
  return enterWith(env, identity);
}

/**
 * Gives the identity to an account that already lists it. False when it opens
 * another account.
 */
export async function claim(env: Env, identity: Identity, id: string): Promise<boolean> {
  const holding = claimOf(env, identity);
  const holder = await holding.holder();
  if (holder === id) return true;
  if (holder && (await accountOf(env, holder).lists(identity))) return false;
  return holding.pass(holder, id);
}
