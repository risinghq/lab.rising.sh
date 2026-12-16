import type { Frontier } from "./frontier";
import { links, siteOf } from "./links";
import type { Seen } from "./seen";

export interface Fetched {
  status: number;
  body: string;
}

export interface CrawlOptions {
  frontier: Frontier;
  seen: Seen;
  fetchPage: (url: string) => Promise<Fetched>;
  /** The most pages in progress at once. */
  inFlight: number;
  /** The crawl stops starting pages after this long. */
  forMs: number;
}

export interface CrawlStats {
  pages: number;
  failed: number;
  bytes: number;
  linksFound: number;
  linksNew: number;
  seconds: number;
}

/**
 * Fetches pages from the frontier, up to `inFlight` at a time, and queues every new address
 * that a fetched page links to. Pages already started finish before it returns.
 */
export async function crawl(options: CrawlOptions): Promise<CrawlStats> {
  const { frontier, seen, fetchPage, inFlight, forMs } = options;
  const stats: CrawlStats = {
    pages: 0,
    failed: 0,
    bytes: 0,
    linksFound: 0,
    linksNew: 0,
    seconds: 0,
  };
  const started = performance.now();
  const stopAt = started + forMs;
  let active = 0;
  let wake = () => {};

  const visit = async (url: string, site: string, depth: number) => {
    try {
      const page = await fetchPage(url);
      stats.bytes += page.body.length;
      if (page.status === 200) {
        stats.pages++;
        for (const link of await links(page.body, url)) {
          stats.linksFound++;
          if (!seen.addNew(link)) continue;
          stats.linksNew++;
          frontier.add(link, siteOf(link), depth + 1);
        }
      } else stats.failed++;
    } catch {
      stats.failed++;
    } finally {
      frontier.done(site, performance.now());
      active--;
      wake();
    }
  };

  while (performance.now() < stopAt) {
    let waitMs = stopAt - performance.now();
    let nothingLeft = false;
    while (active < inFlight) {
      const next = frontier.take(performance.now());
      if (typeof next === "number") {
        nothingLeft = next === Infinity;
        waitMs = Math.min(waitMs, next);
        break;
      }
      active++;
      void visit(next.url, next.site, next.depth);
    }
    if (nothingLeft && active === 0) break;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, Math.max(1, Math.min(waitMs, 1000)));
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }
  while (active > 0) await new Promise<void>((resolve) => (wake = resolve));
  stats.seconds = (performance.now() - started) / 1000;
  return stats;
}
