import { defineHastPlugin, type PluginFactoryContext } from "satteri";

const REPO = "https://github.com/risinghq/lab.rising.sh/blob/master";
const PAGES: [RegExp, string][] = [
  [/^skills\/system-design\/references\/concepts\/([\w-]+)\.md$/, "/learn/$1/"],
  [/^skills\/system-design\/references\/questions\/([\w-]+)\.md$/, "/practice/$1/"],
  [/^skills\/system-design\/references\/lessons\/([\w-]+)\.md$/, "/learn/$1/"],
  [/^skills\/system-design\/references\/further\/([\w-]+)\.md$/, "/learn/$1/further/"],
  [/^skills\/system-design\/SKILL\.md$/, "/learn/method/"],
  [/^experiments\/([\w-]+)\/README\.mdx?$/, "/experiments/$1/"],
  [/^experiments\/([\w-]+)\/agent-design\.md$/, "/experiments/$1/design/"],
  [/^experiments\/([\w-]+)\/?$/, "/experiments/$1/"],
  [/^experiments\/([\w-]+)\/(.+?)\/?$/, "/experiments/$1/files/$2/"],
];

/**
 * Markdown files link each other by relative path, so GitHub and an agent
 * reading the skill can follow them. On the site, a link to a concept, a
 * lesson or an experiment's file goes to its page, and any other relative
 * link goes to the file on GitHub.
 */
export function links({ fileURL }: PluginFactoryContext) {
  const dir = fileURL ? repoDir(fileURL.pathname) : null;
  if (dir === null) return null;
  return defineHastPlugin({
    name: "repo-links",
    element: {
      filter: ["a"],
      visit(a, ctx) {
        const href = String(a.properties.href ?? "");
        if (href === "" || /^[a-z]+:|^\/|^#/.test(href)) return;
        ctx.setProperty(a, "href", siteHref(dir, href));
      },
    },
  });
}

/** `dir` is the linking file's folder, from the repository root, ending in a slash. */
export function siteHref(dir: string, href: string): string {
  const url = new URL(href, `file:///${dir}`);
  const path = url.pathname.slice(1);
  for (const [pattern, page] of PAGES) {
    if (pattern.test(path)) return path.replace(pattern, page) + url.hash;
  }
  return `${REPO}/${path}${url.hash}`;
}

function repoDir(path: string): string | null {
  const match = path.match(/\/((?:skills|experiments)\/(?:.*\/)?)[^/]+$/);
  return match ? match[1] : null;
}
