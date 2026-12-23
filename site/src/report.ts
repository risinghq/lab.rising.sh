export const REPO = "https://github.com/risinghq/lab.rising.sh";

/** A new issue that already names the page. */
export function reportLink(pathname: string): string {
  const issue = new URL(`${REPO}/issues/new`);
  issue.searchParams.set("title", `Mistake on ${pathname}`);
  issue.searchParams.set("body", `Page: https://lab.rising.sh${pathname}\n\nWhat is wrong:\n`);
  return issue.href;
}
