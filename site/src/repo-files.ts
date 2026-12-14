// Every file of every experiment, read at build time, so the site can show a
// build's source without linking to the repository on GitHub. The README and
// the agent design render as pages of their own.
const raw = import.meta.glob(
  [
    "../../experiments/*/**/*",
    "!../../experiments/*/node_modules/**",
    "!../../experiments/*/README.{md,mdx}",
    "!../../experiments/*/agent-design.md",
  ],
  { query: "?raw", import: "default", eager: true },
) as Record<string, string>;

export interface RepoEntry {
  experiment: string;
  // Path inside the experiment folder; "" is the folder itself.
  path: string;
  // A file's text, or null for a folder.
  text: string | null;
  children: string[];
}

export function experimentEntries(): RepoEntry[] {
  const files = new Map<string, string>();
  for (const [key, text] of Object.entries(raw)) {
    files.set(key.replace("../../experiments/", ""), text);
  }
  const entries = new Map<string, RepoEntry>();
  const folder = (full: string): RepoEntry => {
    const [experiment, ...rest] = full.split("/");
    let entry = entries.get(full);
    if (!entry) {
      entry = { experiment, path: rest.join("/"), text: null, children: [] };
      entries.set(full, entry);
    }
    return entry;
  };
  for (const [full, text] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    const parts = full.split("/");
    for (let i = 1; i < parts.length; i++) {
      const parent = folder(parts.slice(0, i).join("/"));
      const child = parts.slice(0, i + 1).join("/");
      const name = parts[i] + (i < parts.length - 1 ? "/" : "");
      if (!parent.children.includes(name)) parent.children.push(name);
      if (i === parts.length - 1) {
        entries.set(child, {
          experiment: parts[0],
          path: parts.slice(1).join("/"),
          text,
          children: [],
        });
      }
    }
  }
  return [...entries.values()];
}
