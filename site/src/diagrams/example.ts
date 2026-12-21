import { connect } from "../../shared/diagram.ts";

const BLOCK = /^```mermaid\n([\s\S]*?)^```$/gm;
const LINK = /\s*(<-->|-->|-\.->)(?:\|([^|]*)\|)?\s*/;
const NODE = /^(\w+)(?:\[\((.+)\)\]|\[\[(.+)\]\]|\[(.+)\])?$/;

interface Link {
  from: string;
  to: string;
  label: string;
}

/**
 * The flowchart of an example design, in the text that the canvas edits. It
 * reads the Mermaid that docs/questions.md allows and throws on any other.
 */
export function exampleDiagram(body: string): string {
  const blocks = [...body.matchAll(BLOCK)];
  if (blocks.length !== 1) throw new Error(`Expected 1 Mermaid diagram, found ${blocks.length}`);
  const [head, ...lines] = blocks[0]![1]!.trim().split("\n");
  if (head !== "flowchart LR") throw new Error(`Expected "flowchart LR", found "${head}"`);

  const names = new Map<string, string>();
  const links = lines.flatMap((line) => readLine(line.trim(), names));
  const shown = numberTwins(names);
  const edges = links.map(({ from, to, label }) => ({
    from: shown.get(from)!,
    to: shown.get(to)!,
    label,
  }));
  return connect("", ...edges);
}

/** Reads a chain of links, and adds the names it gives to `names`. */
function readLine(line: string, names: Map<string, string>): Link[] {
  const parts = line.split(LINK);
  if (parts.length < 4) throw new Error(`Cannot read the diagram line "${line}"`);
  const links: Link[] = [];
  for (let i = 0; i + 3 < parts.length; i += 3) {
    const [left, arrow, label = "", right] = parts.slice(i, i + 4);
    for (const from of readNodes(left!, names)) {
      for (const to of readNodes(right!, names)) {
        links.push({ from, to, label });
        if (arrow === "<-->") links.push({ from: to, to: from, label: "" });
      }
    }
  }
  return links;
}

function readNodes(text: string, names: Map<string, string>): string[] {
  return text.split(" & ").map((node) => {
    const match = NODE.exec(node);
    if (!match) throw new Error(`Cannot read the diagram node "${node}"`);
    const [, id, store, queue, box] = match;
    const name = store ?? queue ?? box;
    if (name || !names.has(id!)) names.set(id!, name ? plainName(name) : id!);
    return id!;
  });
}

/** A colon ends a name in the canvas text, so the words after it go in brackets. */
function plainName(name: string): string {
  const [head, ...rest] = name.replaceAll(/\s*<br\/>\s*/g, " ").split(/:\s+/);
  return rest.length > 0 ? `${head} (${rest.join(", ")})` : head!;
}

/** The canvas knows a component by its name, so two with one name get numbers. */
function numberTwins(names: Map<string, string>): Map<string, string> {
  const all = [...names.values()];
  const seen = new Map<string, number>();
  return new Map(
    [...names].map(([id, name]) => {
      if (all.filter((other) => other === name).length === 1) return [id, name];
      const number = (seen.get(name) ?? 0) + 1;
      seen.set(name, number);
      return [id, `${name} ${number}`];
    }),
  );
}
