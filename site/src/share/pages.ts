/** Not worth sending to another person: the reader's own records, a canvas, a source file. */
const UNSHARED = [
  /^\/404/,
  /^\/account\//,
  /^\/practice\/history\//,
  /^\/practice\/[^/]+\/(run|example)\/$/,
  /\/files\//,
];

export const isShared = (pathname: string) => !UNSHARED.some((page) => page.test(pathname));

/** The address of the image that a chat or a feed shows for a page. */
export function shareImage(pathname: string): string {
  const name = isShared(pathname) && pathname.replace(/^\/|\/$/g, "");
  return `/share/${name || "home"}.png`;
}
