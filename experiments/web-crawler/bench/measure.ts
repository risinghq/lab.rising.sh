/** Runs the tests. `bun run measure NAME…` does only those. */
import { measure } from "@lab/bench-kit/sittings";
import { Lab } from "./lab";
import { change } from "./runs/change";
import { crawl } from "./runs/crawl";
import { pages } from "./runs/pages";
import { seen } from "./runs/seen";
import { sites } from "./runs/sites";
import { CRAWLS, FROM, TO } from "./settings";

const lab = await Lab.open(
  `${Bun.env.BENCH_DIR ?? "/var/tmp"}/web-crawler-bench`,
);
try {
  await measure({
    lab,
    runs: { sites, change, seen, pages, crawl },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url),
    about: { crawls: CRAWLS, from: FROM, to: TO },
  });
} finally {
  await lab.close();
}
process.exit(0);
