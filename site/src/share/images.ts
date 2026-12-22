import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { drawCard } from "./card.ts";
import { isShared, shareImage } from "./pages.ts";

const ENTITIES: Record<string, string> = {
  "&#34;": '"',
  "&#38;": "&",
  "&quot;": '"',
  "&amp;": "&",
};

function property(html: string, name: string, path: string): string {
  const content = new RegExp(`<meta property="og:${name}" content="([^"]*)"`).exec(html)?.[1];
  if (!content) throw new Error(`${path} is shared and has no og:${name}`);
  return content.replace(/&(#34|#38|quot|amp);/g, (entity) => ENTITIES[entity]!);
}

/**
 * Draws the share image of each built page from the title and description in
 * its head, so the image says what the page says.
 */
export const shareImages = (): AstroIntegration => ({
  name: "share-images",
  hooks: {
    "astro:build:done": async ({ dir, pages, logger }) => {
      const paths = pages.map(({ pathname }) => `/${pathname}`).filter(isShared);
      for (const path of paths) {
        const html = await readFile(new URL(`.${path}index.html`, dir), "utf8");
        const card = await drawCard({
          section: path.startsWith("/practice/drills/") ? "drills" : path.split("/")[1]!,
          title: property(html, "title", path),
          description: property(html, "description", path),
        });
        const file = fileURLToPath(new URL(`.${shareImage(path)}`, dir));
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, card);
      }
      logger.info(`${paths.length} share images drawn`);
    },
  },
});
