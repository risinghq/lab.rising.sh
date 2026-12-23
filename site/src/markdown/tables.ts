import { defineHastPlugin } from "satteri";
import type { Element, ElementContent } from "hast";

/** From this many columns, a table does not fit a phone. */
const WIDE = 4;

/**
 * A wide table becomes one block a row on a phone (prose/tables.css), so each
 * cell carries the name of its column. The roles are written out because a
 * browser drops them from a table that is not displayed as one.
 *
 * A narrower table can still scroll sideways, and a scrolling region must take
 * keyboard focus. An empty corner is a plain cell, since it heads nothing.
 */
export const tables = defineHastPlugin({
  name: "tables",
  element: {
    filter: ["table"],
    visit(node, ctx) {
      const columns = headings(node as Element);
      const wide = columns.length >= WIDE;
      const built = rebuild(node as Element, columns, wide);
      const properties = { ...built.properties, tabIndex: 0 };
      ctx.replaceNode(node, {
        ...built,
        properties: wide ? { ...properties, className: ["wide"], role: "table" } : properties,
      });
    },
  },
});

function rebuild(node: Element, columns: string[], wide: boolean): Element {
  const row = node.tagName === "tr";
  let column = 0;
  const children = node.children.map((child) => {
    if (child.type !== "element") return child;
    return row ? cell(child, columns[column++] ?? "", wide) : rebuild(child, columns, wide);
  });
  const role = row ? "row" : "rowgroup";
  return { ...node, children, properties: wide ? { ...node.properties, role } : node.properties };
}

function cell(node: Element, column: string, wide: boolean): Element {
  const empty = node.children.length === 0;
  const tagName = empty ? "td" : node.tagName;
  if (!wide) return { ...node, tagName };
  if (tagName === "th")
    return { ...node, properties: { ...node.properties, role: "columnheader" } };
  // One element for the value, so it stays whole beside the column's name.
  const value: Element = {
    type: "element",
    tagName: "span",
    properties: {},
    children: node.children,
  };
  return {
    ...node,
    tagName,
    properties: { ...node.properties, role: "cell", dataColumn: column },
    children: empty ? [] : [value],
  };
}

function headings(node: Element): string[] {
  return node.children.flatMap((child) => {
    if (child.type !== "element") return [];
    return child.tagName === "th" ? [text(child)] : headings(child);
  });
}

function text(node: ElementContent): string {
  if (node.type === "text") return node.value;
  return node.type === "element" ? node.children.map(text).join("") : "";
}
