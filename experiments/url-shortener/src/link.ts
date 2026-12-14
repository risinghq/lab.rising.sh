/** What a redirect needs to know about a link. */
export interface Link {
  url: string;
  /** Milliseconds since the epoch, or null for a link that never expires. */
  expiresAt: number | null;
}

export interface NewLink extends Link {
  code: string;
  creatorId: string;
}

export function isExpired(link: Link, now: number): boolean {
  return link.expiresAt !== null && link.expiresAt <= now;
}
