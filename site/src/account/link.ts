// The link that signs another device in. The ticket is in the fragment, which a
// browser never sends to a server, so it is in no log.

const PREFIX = "#link=";

export const linkFor = (ticket: string) => `${location.origin}/account/${PREFIX}${ticket}`;

/** The ticket of the link that opened this page. */
export function linkTicket(): string | undefined {
  return location.hash.startsWith(PREFIX) ? location.hash.slice(PREFIX.length) : undefined;
}

export function forgetLink(): void {
  history.replaceState(null, "", location.pathname);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}
