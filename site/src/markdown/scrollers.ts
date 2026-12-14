import { defineHastPlugin } from "satteri";

/**
 * Wide tables scroll sideways (prose/tables.css), and a scrolling region must
 * take keyboard focus so a keyboard user can scroll it.
 */
export const scrollers = defineHastPlugin({
  name: "focusable-scrollers",
  element: {
    filter: ["table"],
    visit(table, ctx) {
      ctx.setProperty(table, "tabIndex", 0);
    },
  },
});
