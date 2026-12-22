import { METHOD } from "../../shared/addresses.ts";

/** Not worth sending to another person: the reader's own records, a canvas, a source file. */
const UNSHARED = [
  /^\/404/,
  /^\/account\//,
  /^\/search\//,
  /^\/problems\/[^/]+\/(practice|example)\/$/,
  /\/files\//,
];

export const isShared = (pathname: string) => !UNSHARED.some((page) => page.test(pathname));

/** A page the search finds: one with its own text, not an index of others. */
export const isSearched = (pathname: string) =>
  isShared(pathname) && (pathname === METHOD || /^\/[^/]+\/[^/]+\//.test(pathname));

/** The address of the image that a chat or a feed shows for a page. */
export function shareImage(pathname: string): string {
  const name = isShared(pathname) && pathname.replace(/^\/|\/$/g, "");
  return `/share/${name || "home"}.png`;
}
