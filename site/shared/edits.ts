// Changes to a diagram that the reader asks for in words. The page and the
// Worker share this, so it must stay free of Astro, DOM and Worker imports.

import {
  addPart,
  cleanName,
  connect,
  joinSteps,
  keyOf,
  relabel,
  removeEdge,
  removePart,
  rename,
  type DrawnEdge,
} from "./diagram.ts";

/** What an edit can do, and the fields it reads. The others are empty. */
export const EDITS = {
  add: ["part"],
  connect: ["part", "to", "label"],
  rename: ["part", "to"],
  relabel: ["part", "to", "label"],
  remove: ["part"],
  // The label says which arrow, when several join the two parts.
  disconnect: ["part", "to", "label"],
} as const;

export interface DiagramEdit {
  do: keyof typeof EDITS;
  part: string;
  /** The part at the end of the arrow, or the new name of a renamed part. */
  to: string;
  label: string;
}

export interface EditRequest {
  command: string;
  /** The diagram so far, earlier steps first. */
  diagram: string;
}

export interface EditReply {
  edits: DiagramEdit[];
}

/** The longest command, in characters. */
export const MAX_COMMAND = 1000;

/** The most edits of one command. */
export const MAX_EDITS = 16;

export interface Edited {
  text: string;
  /** The keys of each renamed part, before and after. */
  renamed: [string, string][];
  /** One sentence for each edit that changed the diagram. */
  done: string[];
  /** One sentence for each edit that did not, with the reason. */
  refused: string[];
}

/** Applies the edits in order to the open step's text. An edit that cannot apply is left out. */
export function applyEdits(earlier: string[], text: string, edits: DiagramEdit[]): Edited {
  const result: Edited = { text, renamed: [], done: [], refused: [] };
  for (const edit of edits) {
    const outcome = applyOne(earlier, result.text, edit);
    if ("refused" in outcome) {
      result.refused.push(outcome.refused);
      continue;
    }
    result.text = outcome.text;
    result.done.push(outcome.done);
    if (edit.do === "rename") result.renamed.push([keyOf(edit.part), keyOf(edit.to)]);
  }
  return result;
}

type Outcome = { text: string; done: string } | { refused: string };

function applyOne(earlier: string[], text: string, edit: DiagramEdit): Outcome {
  // Line numbers shift with every edit, so each one reads the diagram again.
  const { nodes, edges } = joinSteps(earlier, text);
  const [key, toKey] = [keyOf(edit.part), keyOf(edit.to)];
  const [node, toNode] = [key, toKey].map((k) => nodes.find((each) => each.key === k));
  const part = node?.name ?? cleanName(edit.part);
  const to = toNode?.name ?? cleanName(edit.to);
  const between = edges.filter((edge) => edge.from === key && edge.to === toKey);
  const missing = (name: string) => ({ refused: `${name} is not in the diagram.` });
  const noArrow = { refused: `There is no arrow from ${part} to ${to}.` };

  switch (edit.do) {
    case "add":
      if (node) return { refused: `${part} is already in the diagram.` };
      return { text: addPart(text, part), done: `Added ${part}.` };

    case "connect":
      if (between.some((edge) => !edit.label || isLabelled(edge, edit.label))) {
        return { refused: `${part} already has that arrow to ${to}.` };
      }
      return {
        text: connect(text, { from: part, to, label: edit.label }),
        done: `Connected ${part} to ${to}.`,
      };

    case "rename":
      if (!node) return missing(part);
      if (!node.current) return { refused: `An earlier step added ${part}. Rename it there.` };
      if (toNode && toKey !== key) return { refused: `${to} is already in the diagram.` };
      return {
        text: rename(text, key, edit.to),
        done: `Renamed ${part} to ${cleanName(edit.to)}.`,
      };

    case "remove":
      if (!node) return missing(part);
      if (!node.current) return { refused: `An earlier step added ${part}. Remove it there.` };
      return { text: removePart(text, key), done: `Removed ${part}.` };

    case "relabel": {
      const [arrow, another] = between;
      if (!arrow) return noArrow;
      if (another) {
        return { refused: `Several arrows go from ${part} to ${to}. Select the one to change.` };
      }
      if (arrow.line === undefined) return fromEarlier(part, to, "Change");
      return {
        text: relabel(text, arrow.line, edit.label),
        done: `Changed the arrow from ${part} to ${to}.`,
      };
    }

    case "disconnect": {
      const meant = between.filter((edge) => !edit.label || isLabelled(edge, edit.label));
      if (!meant.length) return noArrow;
      const lines = meant.flatMap((edge) => edge.line ?? []);
      if (!lines.length) return fromEarlier(part, to, "Remove");
      // From the last line up, so that the lines still to go keep their numbers.
      const left = lines.sort((a, b) => b - a).reduce(removeEdge, text);
      return { text: left, done: `Removed the arrow from ${part} to ${to}.` };
    }
  }
}

const isLabelled = (edge: DrawnEdge, label: string) =>
  edge.label.toLowerCase() === label.trim().toLowerCase();

const fromEarlier = (from: string, to: string, what: string): Outcome => ({
  refused: `An earlier step added the arrow from ${from} to ${to}. ${what} it there.`,
});
