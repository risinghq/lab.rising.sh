/** Not worth sending to another person: the reader's own records, a canvas, a source file. */
const UNSHARED = [
  /^\/404/,
  /^\/account\//,
  /^\/search\//,
  /^\/practice\/history\//,
  /^\/practice\/[^/]+\/(run|example)\/$/,
  /\/files\//,
];

export const isShared = (pathname: string) => !UNSHARED.some((page) => page.test(pathname));

/** The indexes below a section's own page. */
const INDEXES = ["/learn/concepts/", "/practice/drills/"];

/** A page the search finds: one with its own text, not an index of others. */
export const isSearched = (pathname: string) =>
  isShared(pathname) && /^\/[^/]+\/[^/]+\//.test(pathname) && !INDEXES.includes(pathname);

/** The address of the image that a chat or a feed shows for a page. */
export function shareImage(pathname: string): string {
  const name = isShared(pathname) && pathname.replace(/^\/|\/$/g, "");
  return `/share/${name || "home"}.png`;
}
