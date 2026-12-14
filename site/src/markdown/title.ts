import { defineHastPlugin } from "satteri";

/**
 * A document opens with its own h1, so it reads whole on GitHub and in an
 * installed skill. On the site the page header prints the title, so the h1
 * goes.
 */
export const title = defineHastPlugin({
  name: "page-title",
  element: {
    filter: ["h1"],
    visit(heading, ctx) {
      ctx.removeNode(heading);
    },
  },
});
