import { refuse, type Env } from "./env.ts";

export const addressOf = (request: Request) => request.headers.get("cf-connecting-ip") ?? "";

/** Refuses a call from another site, or one too many from the address in a minute. */
export async function guard(request: Request, env: Env): Promise<Response | undefined> {
  if (request.method !== "POST") return refuse(405, "Use POST");
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return refuse(403, "Other sites cannot call this");
  const { success } = await env.PACE.limit({ key: addressOf(request) });
  return success ? undefined : refuse(429, "Too many calls in a minute");
}
