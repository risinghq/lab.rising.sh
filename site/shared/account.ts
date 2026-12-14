// What the account routes say to the page.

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
  /** Browsers signed in, this one included. */
  browsers: number;
}

/** The start of a passkey prompt: what the browser needs, and the ticket to send back. */
export interface Prompt<Options> {
  ticket: string;
  options: Options;
}

/** How long a link for another device works. */
export const LINK_MINUTES = 10;

export const MAX_PASSKEYS = 10;
