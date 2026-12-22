import { askClaude, costOf, type Message } from "./claude.ts";
import { refuse, type Env } from "./env.ts";
import { addressOf, guard } from "./guard.ts";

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
  if (!env.ANTHROPIC_API_KEY) return refuse(503, "Claude is off");
  const refused = await guard(request, env);
  if (refused) return refused;

  const input: unknown = await request.json().catch(() => undefined);
  const call = await prepare(input, new URL(request.url).origin);
  if (call instanceof Response) return call;

  const meter = env.METER.getByName("site");
  if (!(await meter.admit(addressOf(request), "models")))
    return refuse(503, "The budget of today is spent");

  let reply: object | undefined;
  try {
    const signal = AbortSignal.timeout(CLAUDE_TIMEOUT_MS);
    const message = await askClaude(env.ANTHROPIC_API_KEY, call.body, signal);
    ctx.waitUntil(meter.spend("models", costOf(message.usage)));
    reply = call.read(message);
  } catch (error) {
    console.error(error);
  }
  return reply ? Response.json(reply) : refuse(502, "Claude did not answer");
}
