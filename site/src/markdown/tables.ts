import { defineHastPlugin } from "satteri";

/**
 * Wide tables scroll sideways (prose/tables.css), and a scrolling region must
 * take keyboard focus so a keyboard user can scroll it. An empty corner is a
 * plain cell, since it heads nothing.
 */
export const tables = defineHastPlugin({
  name: "tables",
  element: {
    filter: ["table", "th"],
    visit(node, ctx) {
      if (node.tagName === "table") ctx.setProperty(node, "tabIndex", 0);
      else if (node.children.length === 0) ctx.replaceNode(node, { ...node, tagName: "td" });
    },
  },
});
