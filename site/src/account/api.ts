import { writeState } from "./state.ts";

/** A browser refuses to finish a larger request after the page closes. */
const KEEPALIVE_LIMIT = 60_000;

/**
 * Asks the account. Throws an error whose message is written for the reader. An
 * account that no longer knows this browser signs it out.
 */
export async function call<Reply>(route: string, body: object = {}): Promise<Reply> {
  const json = JSON.stringify(body);
  const response = await fetch(`/api/account/${route}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: json,
    keepalive: new Blob([json]).size < KEEPALIVE_LIMIT,
  }).catch(() => {
    throw new Error("The lab did not answer. Check your connection.");
  });
  const reply = await response.json().catch(() => ({}));
  if (response.status === 401) writeState(undefined);
  if (!response.ok) throw new Error(reply.reason ?? "The lab had a problem.");
  return reply as Reply;
}
