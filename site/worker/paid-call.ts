import { askClaude, costOf, type Message } from "./claude.ts";
import { refuse, type Env } from "./env.ts";

const CLAUDE_TIMEOUT_MS = 25_000;

interface Call {
  /** The body of the Messages API call. */
  body: object;
  /** Reads the reply for the page, or undefined when it cannot be used. */
  read: (message: Message) => object | undefined;
}

/**
 * Answers one post from the site with one call to Claude, inside the pace of
 * the address and the budget of the day. `prepare` checks the input and writes
 * the call, or refuses it.
 */
export async function paidCall(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  prepare: (input: unknown, origin: string) => Call | Response | Promise<Call | Response>,
): Promise<Response> {
  const { origin } = new URL(request.url);
  if (request.method !== "POST") return refuse(405, "Use POST");
  if (request.headers.get("origin") !== origin) return refuse(403, "Other sites cannot call this");
  if (!env.ANTHROPIC_API_KEY) return refuse(503, "Claude is off");

  const address = request.headers.get("cf-connecting-ip") ?? "";
  const { success } = await env.PACE.limit({ key: address });
  if (!success) return refuse(429, "Too many calls in a minute");

  const call = await prepare(await request.json().catch(() => undefined), origin);
  if (call instanceof Response) return call;

  const meter = env.METER.getByName("site");
  if (!(await meter.admit(address))) return refuse(503, "The budget of today is spent");

  let reply: object | undefined;
  try {
    const signal = AbortSignal.timeout(CLAUDE_TIMEOUT_MS);
    const message = await askClaude(env.ANTHROPIC_API_KEY, call.body, signal);
    ctx.waitUntil(meter.spend(costOf(message.usage)));
    reply = call.read(message);
  } catch (error) {
    console.error(error);
  }
  return reply ? Response.json(reply) : refuse(502, "Claude did not answer");
}
