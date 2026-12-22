// Signing in at another site, such as GitHub. The reader leaves this page and
// comes back to it, with the result in the fragment.

import {
  isProvider,
  LOGIN_RESULTS,
  PROVIDERS,
  type LoginResult,
  type Provider,
} from "../../shared/account.ts";
import { call } from "./api.ts";

interface LoginReturn {
  provider: Provider;
  result: LoginResult;
}

/** Goes to the provider's page. */
export async function goTo(route: "start" | "connect", provider: string): Promise<void> {
  const { url } = await call<{ url: string }>(`login/${route}`, { provider });
  location.assign(url);
}

/** How the trip that ended on this page went. */
export function loginReturn(): LoginReturn | undefined {
  const [provider, word] = location.hash.slice(1).split("=");
  const result = LOGIN_RESULTS.find((known) => known === word);
  return isProvider(provider) && result ? { provider, result } : undefined;
}

/** What to tell the reader about a trip. The page itself shows the other results. */
export function describeReturn({ provider, result }: LoginReturn): string | undefined {
  const name = PROVIDERS[provider];
  if (result === "failed") return `${name} did not sign you in. Try again.`;
  if (result === "connected") return `${name} now opens this account too.`;
  if (result !== "taken") return undefined;
  return `This ${name} login opens another account. Sign in to that one and disconnect ${name} there first.`;
}
