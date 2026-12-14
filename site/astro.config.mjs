import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import { satteri } from "@astrojs/markdown-satteri";
import { diagrams } from "./src/markdown/diagrams.ts";
import { links } from "./src/markdown/links.ts";
import { scrollers } from "./src/markdown/scrollers.ts";
import { steps } from "./src/markdown/steps.ts";
import { title } from "./src/markdown/title.ts";

export default defineConfig({
  site: "https://lab.rising.sh",
  markdown: {
    processor: satteri({
      mdastPlugins: [diagrams],
      hastPlugins: [title, links, scrollers, steps],
    }),
    shikiConfig: { theme: "github-light-high-contrast" },
  },
  integrations: [mdx()],
});
