// What the account routes say to the page.

/** The sites a reader can sign in with, and their names. */
export const PROVIDERS = { github: "GitHub", gitlab: "GitLab" } as const;
export type Provider = keyof typeof PROVIDERS;
/** The ones the page offers: those whose app is registered. */
export const OFFERED: Provider[] = ["github"];
export const isProvider = (value: unknown): value is Provider =>
  typeof value === "string" && Object.hasOwn(PROVIDERS, value);

/** One user of a provider. `user` is their number there: no name, no email. */
export interface Identity {
  provider: Provider;
  user: string;
}

/**
 * How a trip to a provider ended:
 * - `in`: signed in.
 * - `new`: no account uses this login yet, and the browser can make one.
 * - `connected`: the account now opens with this login too.
 * - `taken`: the login already opens another account.
 */
export const LOGIN_RESULTS = ["in", "new", "connected", "taken", "failed"] as const;
export type LoginResult = (typeof LOGIN_RESULTS)[number];

export interface PasskeyInfo {
  id: string;
  addedAt: number;
  usedAt: number;
}

export interface AccountSummary {
  createdAt: number;
  runs: number;
  drills: number;
  passkeys: PasskeyInfo[];
  /** At most one for each provider. */
  logins: { provider: Provider; addedAt: number }[];
  /** Browsers signed in, this one included. */
  browsers: number;
}

/** Whether one way in can go and still leave another. */
export const hasSpareWayIn = ({ passkeys, logins }: Pick<AccountSummary, "passkeys" | "logins">) =>
  passkeys.length + logins.length > 1;

/** The start of a passkey prompt: what the browser needs, and the ticket to send back. */
export interface Prompt<Options> {
  ticket: string;
  options: Options;
}

/** How long a link for another device works. */
export const LINK_MINUTES = 10;

export const MAX_PASSKEYS = 10;
