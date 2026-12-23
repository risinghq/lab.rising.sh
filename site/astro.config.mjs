import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import { satteri } from "@astrojs/markdown-satteri";
import { fonts } from "./src/fonts.ts";
import { diagrams } from "./src/markdown/diagrams.ts";
import { guide } from "./src/markdown/guide.ts";
import { links } from "./src/markdown/links.ts";
import { steps } from "./src/markdown/steps.ts";
import { tables } from "./src/markdown/tables.ts";
import { title } from "./src/markdown/title.ts";
import { words } from "./src/markdown/words.ts";
import { searchIndex } from "./src/search/index.ts";
import { shareImages } from "./src/share/images.ts";
import { isShared } from "./src/share/pages.ts";

export default defineConfig({
  site: "https://lab.rising.sh",
  fonts,
  prerenderConflictBehavior: "error",
  markdown: {
    processor: satteri({
      mdastPlugins: [diagrams],
      hastPlugins: [title, guide, links, tables, words, steps],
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
