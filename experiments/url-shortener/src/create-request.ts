import type { Link } from "./link";

const ALIAS = /^[0-9A-Za-z_-]{3,32}$/;
// The site's own paths. An alias must not hide one of them.
const RESERVED = new Set(["urls", "login", "admin", "api"]);

export interface CreateRequest extends Link {
  alias?: string;
}

/** Reads the body of POST /urls, or returns what is wrong with it. */
export function parseCreate(body: unknown, now: number): CreateRequest | { error: string } {
  if (typeof body !== "object" || body === null) return { error: "Send a JSON object." };
  const { url, alias, expiresAt } = body as Record<string, unknown>;

  if (typeof url !== "string" || !isWebUrl(url)) return { error: "url must be an http or https URL." };
  if (alias !== undefined && !isAllowedAlias(alias)) return { error: "This alias is not allowed." };
  if (expiresAt === undefined) return { url, alias, expiresAt: null };

  const expiry = typeof expiresAt === "string" ? Date.parse(expiresAt) : NaN;
  if (!(expiry > now)) return { error: "expiresAt must be a date in the future." };
  return { url, alias, expiresAt: expiry };
}

function isWebUrl(url: string): boolean {
  const protocol = URL.parse(url)?.protocol;
  return protocol === "http:" || protocol === "https:";
}

function isAllowedAlias(alias: unknown): alias is string {
  return typeof alias === "string" && ALIAS.test(alias) && !RESERVED.has(alias.toLowerCase());
}
