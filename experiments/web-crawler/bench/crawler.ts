/**
 * Crawls the made-up web from 100 sites for a warm-up, then for the measured time, and prints
 * what the measured part did as one line of JSON. `bun bench/crawler.ts PORT IN_FLIGHT`.
 */
import { crawl } from "../src/crawl";
import { Frontier } from "../src/frontier";
import { FingerprintSet } from "../src/seen";
import { CRAWL_SECONDS, LIMITS, WARM_SECONDS } from "./settings";

const [port, inFlight] = Bun.argv.slice(2).map(Number) as [number, number];
const origin = `http://127.0.0.1:${port}`;
const frontier = new Frontier(LIMITS);
const seen = new FingerprintSet(10_000_000);
for (let i = 0; i < 100; i++) {
  const url = `https://site${i}.example/p0`;
  seen.addNew(url);
  frontier.add(url, `site${i}.example`, 0);
}

const fetchPage = async (url: string) => {
  const { hostname, pathname } = new URL(url);
  const response = await fetch(`${origin}/${hostname}${pathname}`);
  return { status: response.status, body: await response.text() };
};

await crawl({
  frontier,
  seen,
  fetchPage,
  inFlight,
  forMs: WARM_SECONDS * 1000,
});
await fetch(`${origin}/reset`);
const cpu = process.cpuUsage();
const result = await crawl({
  frontier,
  seen,
  fetchPage,
  inFlight,
  forMs: CRAWL_SECONDS * 1000,
});
const used = process.cpuUsage(cpu);
console.log(
  JSON.stringify({
    ...result,
    cpuMsPerPage: (used.user + used.system) / 1000 / result.pages,
    queued: frontier.size,
    sitesKnown: frontier.siteCount,
    rejected: frontier.rejected,
  }),
);
process.exit(0);
