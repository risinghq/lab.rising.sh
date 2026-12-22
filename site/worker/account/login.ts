import type { Identity, LoginResult, Provider } from "../../shared/account.ts";
import { refuse, type Env } from "../env.ts";
import { issueTicket, takeTicket } from "../ticket.ts";
import { claim, enterWith, openWith } from "./claim.ts";
import type { Site } from "./passkeys.ts";
import { authorizeUrl, readUser, secret } from "./providers.ts";
import { cookieIn, readSession, RULES, sessionCookie, type Session } from "./session.ts";

const SECONDS = 600;

// Holds the ticket of a login on its way. It ties the login to this browser, so
// a callback address made by somebody else signs nobody in.
const NAME = "__Host-lab-login";
const loginCookie = (ticket: string) => `${NAME}=${ticket}; Max-Age=${SECONDS}; ${RULES}`;
const noLogin = `${NAME}=; Max-Age=0; ${RULES}`;

/** A reader who is at the provider's page. */
interface Trip {
  provider: Provider;
  state: string;
  verifier: string;
  /** The account to connect. Absent when signing in. */
  connect?: string;
}

/** An identity that is proved and opens no account yet. */
interface Offer {
  offer: Identity;
}

const takeLogin = <T>(request: Request, env: Env) =>
  takeTicket<Partial<T>>(env, cookieIn(request, NAME));

/** Answers with the address of the provider's page. */
export async function startLogin(
  env: Env,
  site: Site,
  provider: Provider,
  connect?: string,
): Promise<Response> {
  const trip: Trip = { provider, state: secret(), verifier: secret(), connect };
  const url = await authorizeUrl(env, site.origin, provider, trip);
  if (!url) return refuse(503, "This login is off right now.");
  const cookie = loginCookie(await issueTicket(env, trip, SECONDS));
  return Response.json({ url }, { headers: { "set-cookie": cookie } });
}

/** Where the provider sends the reader back to. Always ends on the account page. */
export async function finishLogin(
  request: Request,
  env: Env,
  provider: Provider,
): Promise<Response> {
  const land = (result: LoginResult, ...cookies: string[]) => {
    const headers = new Headers({
      location: `/account/#${provider}=${result}`,
      "cache-control": "no-store",
    });
    for (const cookie of cookies) headers.append("set-cookie", cookie);
    return new Response(null, { status: 303, headers });
  };

  try {
    const { origin, searchParams } = new URL(request.url);
    const trip = await takeLogin<Trip>(request, env);
    const code = searchParams.get("code");
    const ours = trip?.state && trip.state === searchParams.get("state");
    if (!code || !ours || !trip.verifier || trip.provider !== provider) {
      return land("failed", noLogin);
    }
    const user = await readUser(env, origin, provider, code, trip.verifier);
    const identity: Identity = { provider, user };
    if (trip.connect) {
      const session = readSession(request, env);
      if (session?.id !== trip.connect) return land("failed", noLogin);
      return land(await connect(env, session, identity), noLogin);
    }
    const entry = await enterWith(env, identity);
    if (entry) return land("in", sessionCookie(entry.id, entry.token), noLogin);
    const offer: Offer = { offer: identity };
    return land("new", loginCookie(await issueTicket(env, offer, SECONDS)));
  } catch (error) {
    console.error(error);
    return land("failed", noLogin);
  }
}

/** Makes an account for the identity that this browser proved a moment ago. */
export async function acceptOffer(request: Request, env: Env): Promise<Response> {
  const { offer } = (await takeLogin<Offer>(request, env)) ?? {};
  const entry = offer && (await openWith(env, offer));
  if (!entry) return refuse(400, "This took too long. Start again.");
  const headers = new Headers({ "set-cookie": sessionCookie(entry.id, entry.token) });
  headers.append("set-cookie", noLogin);
  return Response.json({}, { headers });
}

async function connect(
  env: Env,
  { account, token, id }: Session,
  identity: Identity,
): Promise<LoginResult> {
  if (!(await account.addLogin(token, identity))) return "failed";
  if (await claim(env, identity, id)) return "connected";
  await account.forget(identity);
  return "taken";
}
