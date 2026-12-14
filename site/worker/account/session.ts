import type { Env } from "../env.ts";
import { SESSION_DAYS, type Account } from "./account.ts";

// The `__Host-` prefix makes the browser refuse the cookie from any other host.
const NAME = "__Host-lab";
const RULES = "Path=/; Secure; HttpOnly; SameSite=Lax";

/** A browser that says it is signed in. Its account decides, from the token. */
export interface Session {
  id: string;
  token: string;
  account: DurableObjectStub<Account>;
}

/** Throws for an id that this site did not make. */
export const accountOf = (env: Env, id: string) => env.ACCOUNT.get(env.ACCOUNT.idFromString(id));

export function readSession(request: Request, env: Env): Session | undefined {
  const cookies = (request.headers.get("cookie") ?? "").split("; ");
  const value = cookies.find((cookie) => cookie.startsWith(`${NAME}=`))?.slice(NAME.length + 1);
  const [id, token] = value?.split(".") ?? [];
  if (!id || !token) return undefined;
  try {
    return { id, token, account: accountOf(env, id) };
  } catch {
    return undefined;
  }
}

export const sessionCookie = (id: string, token: string) =>
  `${NAME}=${id}.${token}; Max-Age=${SESSION_DAYS * 86_400}; ${RULES}`;

export const noCookie = `${NAME}=; Max-Age=0; ${RULES}`;
