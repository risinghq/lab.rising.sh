import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { isProvider, LINK_MINUTES } from "../../shared/account.ts";
import { isSyncRecord, LIMITS, type SyncRequest } from "../../shared/records.ts";
import { refuse, type Env } from "../env.ts";
import { issueTicket, takeTicket } from "../ticket.ts";
import { acceptOffer, finishLogin, startLogin } from "./login.ts";
import {
  accountIdIn,
  newPasskeyOptions,
  readNewPasskey,
  signInOptions,
  type Site,
} from "./passkeys.ts";
import { accountOf, noCookie, readSession, sessionCookie, type Session } from "./session.ts";

const PROMPT_SECONDS = 300;
/** Room for a full batch of records in a script of three bytes a character. */
const MAX_BYTES = 4_000_000;

type Body = Record<string, unknown>;

/** What a passkey prompt must match when it comes back. */
interface Challenge {
  challenge: string;
  /** Absent when signing in: the passkey says which account. */
  account?: string;
}

interface Visit {
  request: Request;
  env: Env;
  site: Site;
  body: Body;
}

const done = (cookie?: string) =>
  Response.json({}, { headers: cookie ? { "set-cookie": cookie } : {} });

const expired = () => refuse(400, "This prompt has expired. Start again.");
const unknownLogin = () => refuse(400, "This login does not exist.");

async function prompt(env: Env, options: { challenge: string }, account?: string) {
  const value: Challenge = { challenge: options.challenge, account };
  return Response.json({ options, ticket: await issueTicket(env, value, PROMPT_SECONDS) });
}

/** Routes that sign a browser in. One address can make only a few calls a minute. */
const DOORS: Record<string, (visit: Visit) => Promise<Response>> = {
  async "create/start"({ env, site }) {
    const id = env.ACCOUNT.newUniqueId().toString();
    return prompt(env, await newPasskeyOptions(site, id, []), id);
  },

  async "create/finish"({ env, site, body }) {
    const ticket = await takeTicket<Challenge>(env, body.ticket);
    if (!ticket?.account) return expired();
    const response = body.response as RegistrationResponseJSON;
    const credential = await readNewPasskey(site, ticket.challenge, response);
    const token = await accountOf(env, ticket.account).open(credential);
    return done(sessionCookie(ticket.account, token));
  },

  async "sign-in/start"({ env, site }) {
    return prompt(env, await signInOptions(site));
  },

  async "sign-in/finish"({ env, site, body }) {
    const ticket = await takeTicket<Challenge>(env, body.ticket);
    if (!ticket?.challenge || ticket.account) return expired();
    const response = body.response as AuthenticationResponseJSON;
    const id = accountIdIn(response);
    const token = await accountOf(env, id).signIn(
      { origin: site.origin, hostname: site.hostname },
      ticket.challenge,
      response,
    );
    if (!token) return refuse(400, "This passkey no longer works here.");
    return done(sessionCookie(id, token));
  },

  async "link/open"({ env, body }) {
    const ticket = await takeTicket<{ link: string }>(env, body.ticket);
    if (!ticket?.link) return refuse(400, "This link was used or has expired. Make a new one.");
    const token = await accountOf(env, ticket.link).startSession();
    return done(sessionCookie(ticket.link, token));
  },

  async "login/start"({ env, site, body }) {
    return isProvider(body.provider) ? startLogin(env, site, body.provider) : unknownLogin();
  },

  "login/create": ({ request, env }) => acceptOffer(request, env),
};

/** Routes of a signed-in browser. Undefined when the account does not know its token. */
const ROOMS: Record<string, (visit: Visit, session: Session) => Promise<Response | undefined>> = {
  async summary(_, { account, token }) {
    const summary = await account.summary(token);
    return summary && Response.json(summary);
  },

  async sync({ body }, { account, token }) {
    if (!isSyncRequest(body)) return refuse(400, "Your answers could not be saved.");
    const reply = await account.sync(token, body);
    return reply && Response.json(reply);
  },

  async "passkey/start"({ env, site }, { account, token, id }) {
    const known = await account.credentials(token);
    return known && prompt(env, await newPasskeyOptions(site, id, known), id);
  },

  async "passkey/finish"({ env, site, body }, { account, token, id }) {
    const ticket = await takeTicket<Challenge>(env, body.ticket);
    if (ticket?.account !== id) return expired();
    const response = body.response as RegistrationResponseJSON;
    const credential = await readNewPasskey(site, ticket.challenge, response);
    return (await account.addPasskey(token, credential)) && done();
  },

  async "passkey/remove"({ body }, { account, token }) {
    return (await account.removePasskey(token, String(body.id))) && done();
  },

  async "login/connect"({ env, site, body }, { account, token, id }) {
    if (!isProvider(body.provider)) return unknownLogin();
    return (await account.summary(token)) && startLogin(env, site, body.provider, id);
  },

  async "login/disconnect"({ body }, { account, token }) {
    if (!isProvider(body.provider)) return unknownLogin();
    return (await account.removeLogin(token, body.provider)) && done();
  },

  async link({ env }, { account, token, id }) {
    if (!(await account.summary(token))) return undefined;
    return Response.json({ ticket: await issueTicket(env, { link: id }, LINK_MINUTES * 60) });
  },

  async "sign-out"(_, { account, token }) {
    await account.signOut(token);
    return done(noCookie);
  },

  async "sign-out/others"(_, { account, token }) {
    return (await account.signOutOthers(token)) && done();
  },

  async delete(_, { account, token }) {
    return (await account.remove(token)) && done(noCookie);
  },
};

function isSyncRequest(body: Body): body is Body & SyncRequest {
  return (
    Number.isSafeInteger(body.since) &&
    Array.isArray(body.records) &&
    body.records.length <= LIMITS.batch &&
    body.records.every(isSyncRecord)
  );
}

export async function account(request: Request, env: Env, route: string): Promise<Response> {
  const site = new URL(request.url);
  const [provider, page] = route.split("/");
  if (request.method === "GET" && page === "callback" && isProvider(provider)) {
    return finishLogin(request, env, provider);
  }
  if (request.method !== "POST") return refuse(405, "Use POST");
  if (request.headers.get("origin") !== site.origin) {
    return refuse(403, "Other sites cannot call this");
  }

  const door = Object.hasOwn(DOORS, route) ? DOORS[route] : undefined;
  const room = Object.hasOwn(ROOMS, route) ? ROOMS[route] : undefined;
  if (!door && !room) return refuse(404, "No such route");
  if (Number(request.headers.get("content-length")) > MAX_BYTES) return refuse(413, "Too large");
  const body = await request.json<Body>().catch(() => undefined);
  if (!body || typeof body !== "object") return refuse(400, "Send JSON");
  const visit: Visit = { request, env, site, body };

  try {
    if (door) {
      const address = request.headers.get("cf-connecting-ip") ?? "";
      const { success } = await env.PACE.limit({ key: `account:${address}` });
      return success ? await door(visit) : refuse(429, "Too many tries. Wait a minute.");
    }
    const session = readSession(request, env);
    return (session && (await room!(visit, session))) ?? refuse(401, "Sign in first.");
  } catch (error) {
    console.error(error);
    return refuse(400, "That did not work. Start again.");
  }
}
