// A practice diagram is text, one arrow per line:
//
//   Client -> URL service: POST /urls
//   [Redis]
//   a line with no arrow is the reader's own note
//
// The drawing is read from the text, and each change to the drawing is a change
// to its lines. So the interviewer, a copied prompt and the canvas all see the
// same diagram.

export interface Edge {
  from: string;
  to: string;
  label: string;
}

export interface DrawnNode {
  key: string;
  name: string;
  /** The open step adds this component, so it can rename or remove it. */
  current: boolean;
}

export interface DrawnEdge {
  from: string;
  to: string;
  label: string;
  /** Its line in `linesOf` the open step's text. Absent for an earlier step's arrow. */
  line?: number;
}

export interface Diagram {
  nodes: DrawnNode[];
  edges: DrawnEdge[];
}

const ARROW = /^(.+?)\s*-+>\s*(.+?)(?:\s*:\s*(.*))?$/;
const ALONE = /^\[(.+)\]$/;

/** A component is one node however its name is capitalised or spaced. */
export function keyOf(name: string): string {
  return cleanName(name).toLowerCase();
}

/** Drops what a name cannot hold, because the text gives it a meaning. */
export function cleanName(name: string): string {
  return oneLine(name.replace(/-+>|:/g, " ")).replace(ALONE, "$1").trim();
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** The lines of a text, with a chain `A -> B -> C` as one line for each arrow. */
export function linesOf(text: string): string[] {
  return text.split("\n").flatMap((line) => {
    const match = ARROW.exec(line.trim());
    if (!match) return [line];
    const [, from, to, label] = match;
    const names = [from!, ...to!.split(/\s*-+>\s*/)];
    if (names.length === 2) return [line];
    return names
      .slice(1)
      .map((name, i) =>
        write({ from: names[i]!, to: name, label: i === names.length - 2 ? (label ?? "") : "" }),
      );
  });
}

function readEdge(line: string): Edge | undefined {
  const match = ARROW.exec(line.trim());
  if (!match) return undefined;
  const from = cleanName(match[1]!);
  const to = cleanName(match[2]!);
  return from && to ? { from, to, label: (match[3] ?? "").trim() } : undefined;
}

function readAlone(line: string): string {
  return cleanName(ALONE.exec(line.trim())?.[1] ?? "");
}

function write({ from, to, label }: Edge): string {
  const arrow = `${cleanName(from)} -> ${cleanName(to)}`;
  return oneLine(label) ? `${arrow}: ${oneLine(label)}` : arrow;
}

/** The components a line draws. */
function namesIn(line: string): string[] {
  const edge = readEdge(line);
  if (edge) return [edge.from, edge.to];
  const alone = readAlone(line);
  return alone ? [alone] : [];
}

/** Joins the diagrams of the earlier steps with the one of the open step. */
export function joinSteps(earlier: string[], current: string): Diagram {
  const nodes = new Map<string, DrawnNode>();
  const edges: DrawnEdge[] = [];
  const seen = new Set<string>();

  const read = (text: string, isCurrent: boolean) => {
    linesOf(text).forEach((line, at) => {
      for (const name of namesIn(line)) {
        const key = keyOf(name);
        if (!nodes.has(key)) nodes.set(key, { key, name, current: isCurrent });
      }
      const edge = readEdge(line);
      if (!edge) return;
      const [from, to] = [keyOf(edge.from), keyOf(edge.to)];
      const same = `${from}\n${to}\n${edge.label.toLowerCase()}`;
      if (seen.has(same)) return;
      // Two equal lines of the open step both show, so a new arrow always appears.
      if (!isCurrent) seen.add(same);
      edges.push({ from, to, label: edge.label, ...(isCurrent && { line: at }) });
    });
  };
  for (const text of earlier) read(text, false);
  read(current, true);
  return { nodes: [...nodes.values()], edges };
}

/** Adds lines after the last one that holds something. */
function append(lines: string[], added: string[]): string {
  return [lines.join("\n").trimEnd(), ...added].filter(Boolean).join("\n");
}

export function addPart(text: string, name: string): string {
  return append(linesOf(text), [`[${cleanName(name)}]`]);
}

/** Adds arrows. A component that stood alone needs no line of its own now. */
export function connect(text: string, ...edges: Edge[]): string {
  const joined = new Set(edges.flatMap(({ from, to }) => [keyOf(from), keyOf(to)]));
  const kept = linesOf(text).filter((line) => !joined.has(keyOf(readAlone(line))));
  return append(kept, edges.map(write));
}

export function relabel(text: string, at: number, label: string): string {
  return linesOf(text)
    .map((line, i) => {
      const edge = i === at ? readEdge(line) : undefined;
      return edge ? write({ ...edge, label }) : line;
    })
    .join("\n");
}

export function rename(text: string, key: string, name: string): string {
  const swap = (old: string) => (keyOf(old) === key ? cleanName(name) : old);
  return linesOf(text)
    .map((line) => {
      const edge = readEdge(line);
      if (edge && [edge.from, edge.to].some((old) => keyOf(old) === key)) {
        return write({ from: swap(edge.from), to: swap(edge.to), label: edge.label });
      }
      return keyOf(readAlone(line)) === key ? `[${cleanName(name)}]` : line;
    })
    .join("\n");
}

/** Removes one arrow. Its components stay on the canvas. */
export function removeEdge(text: string, at: number): string {
  return removeLines(text, (_, i) => i === at);
}

/** Removes a component with its arrows. The components at their other ends stay. */
export function removePart(text: string, key: string): string {
  return removeLines(text, (line) => namesIn(line).some((name) => keyOf(name) === key), key);
}

function removeLines(
  text: string,
  isRemoved: (line: string, at: number) => boolean,
  removedKey?: string,
): string {
  const lines = linesOf(text);
  const kept = lines.filter((line, i) => !isRemoved(line, i));
  const present = new Set(kept.flatMap(namesIn).map(keyOf));
  if (removedKey) present.add(removedKey);
  const alone: string[] = [];
  for (const name of lines.filter(isRemoved).flatMap(namesIn)) {
    if (present.has(keyOf(name))) continue;
    present.add(keyOf(name));
    alone.push(`[${name}]`);
  }
  return append(kept, alone);
}
