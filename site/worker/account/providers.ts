import type { Provider } from "../../shared/account.ts";
import type { Env } from "../env.ts";

const TIMEOUT = 10_000;

interface Keys {
  id: string | undefined;
  secret: string | undefined;
}

interface Service {
  keys: (env: Env) => Keys;
  authorize: string;
  /** What the lab asks for, beyond the identity that every login gives. */
  ask: Record<string, string>;
  token: string;
  user: string;
  headers: Record<string, string>;
  /** The number of the user, which stays the same when they change their name. */
  userId: (reply: Record<string, unknown>) => unknown;
}

const SERVICES: Record<Provider, Service> = {
  github: {
    keys: (env) => ({ id: env.GITHUB_CLIENT_ID, secret: env.GITHUB_CLIENT_SECRET }),
    authorize: "https://github.com/login/oauth/authorize",
    ask: {},
    token: "https://github.com/login/oauth/access_token",
    user: "https://api.github.com/user",
    headers: { accept: "application/vnd.github+json", "x-github-api-version": "2026-03-10" },
    userId: (reply) => reply.id,
  },
  gitlab: {
    keys: (env) => ({ id: env.GITLAB_CLIENT_ID, secret: env.GITLAB_CLIENT_SECRET }),
    authorize: "https://gitlab.com/oauth/authorize",
    ask: { scope: "openid" },
    token: "https://gitlab.com/oauth/token",
    user: "https://gitlab.com/oauth/userinfo",
    headers: { accept: "application/json" },
    userId: (reply) => reply.sub,
  },
};

const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

export const secret = () => encode(crypto.getRandomValues(new Uint8Array(32)));

const callbackOf = (origin: string, provider: Provider) =>
  `${origin}/api/account/${provider}/callback`;

/** The page of the provider that asks the reader. Undefined without the app's keys. */
export async function authorizeUrl(
  env: Env,
  origin: string,
  provider: Provider,
  { state, verifier }: { state: string; verifier: string },
): Promise<string | undefined> {
  const service = SERVICES[provider];
  const { id } = service.keys(env);
  if (!id) return undefined;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const query = new URLSearchParams({
    client_id: id,
    redirect_uri: callbackOf(origin, provider),
    response_type: "code",
    state,
    code_challenge: encode(new Uint8Array(hash)),
    code_challenge_method: "S256",
    ...service.ask,
  });
  return `${service.authorize}?${query}`;
}

/** Trades the code of a callback for the user's number. Throws when it is refused. */
export async function readUser(
  env: Env,
  origin: string,
  provider: Provider,
  code: string,
  verifier: string,
): Promise<string> {
  const service = SERVICES[provider];
  const { id, secret } = service.keys(env);
  if (!id || !secret) throw new Error(`${provider} has no keys`);
  const { access_token: token } = await ask(service.token, {
    method: "POST",
    headers: { accept: "application/json" },
    body: new URLSearchParams({
      client_id: id,
      client_secret: secret,
      code,
      redirect_uri: callbackOf(origin, provider),
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
  });
  if (typeof token !== "string") throw new Error(`${provider} gave no token`);
  const user = service.userId(
    await ask(service.user, { headers: { ...service.headers, authorization: `Bearer ${token}` } }),
  );
  if (!/^\d+$/.test(String(user))) throw new Error(`${provider} gave no user`);
  return String(user);
}

async function ask(url: string, init: RequestInit): Promise<Record<string, unknown>> {
  const headers = new Headers(init.headers);
  headers.set("user-agent", "lab");
  const response = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT) });
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
  return response.json();
}
