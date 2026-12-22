import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { close, createIndex } from "pagefind";

function check(errors: string[]): void {
  if (errors.length > 0) throw new Error(`Pagefind: ${errors.join("; ")}`);
}

/** Indexes the text of the built pages that carry `data-pagefind-body`. */
export const searchIndex = (): AstroIntegration => ({
  name: "search-index",
  hooks: {
    "astro:build:done": async ({ dir, logger }) => {
      const { index, errors } = await createIndex();
      check(errors);
      if (!index) throw new Error("Pagefind made no index");
      const added = await index.addDirectory({ path: fileURLToPath(dir) });
      check(added.errors);
      const written = await index.writeFiles({
        outputPath: fileURLToPath(new URL("./pagefind/", dir)),
      });
      check(written.errors);
      await close();
      logger.info(`${added.page_count} pages read`);
    },
  },
});
