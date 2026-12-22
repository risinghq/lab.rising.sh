import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import { satteri } from "@astrojs/markdown-satteri";
import { fonts } from "./src/fonts.ts";
import { diagrams } from "./src/markdown/diagrams.ts";
import { links } from "./src/markdown/links.ts";
import { steps } from "./src/markdown/steps.ts";
import { tables } from "./src/markdown/tables.ts";
import { title } from "./src/markdown/title.ts";
import { searchIndex } from "./src/search/index.ts";
import { shareImages } from "./src/share/images.ts";
import { isShared } from "./src/share/pages.ts";

export default defineConfig({
  site: "https://lab.rising.sh",
  fonts,
  // Lessons, concepts and the method share /learn/, so two with one id must fail the build.
  prerenderConflictBehavior: "error",
  markdown: {
    processor: satteri({
      mdastPlugins: [diagrams],
      hastPlugins: [title, links, tables, steps],
    }),
    shikiConfig: {
      themes: { light: "github-light-high-contrast", dark: "github-dark-high-contrast" },
      defaultColor: "light-dark()",
    },
  },
  integrations: [
    mdx(),
    sitemap({ filter: (page) => isShared(new URL(page).pathname) }),
    shareImages(),
    searchIndex(),
  ],
});
