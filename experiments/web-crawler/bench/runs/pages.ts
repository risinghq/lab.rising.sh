import { links, siteOf } from "../../src/links";
import { download } from "../commoncrawl";
import { type Lab, percentile, round } from "../lab";
import { NEWEST, PAGES_PER_SECOND } from "../settings";
import { httpResponse, warcRecords } from "../warc";

/** Page counts after which the share of links already seen is taken. */
const CHECKPOINTS = [100, 1_000, 10_000];

/** Real pages from one whole file of the crawl: their size, their links, and the time to find them. */
export async function pages(lab: Lab) {
  let name = "";
  for await (const page of lab.pages(NEWEST)) {
    name = page.filename;
    break;
  }
  const file = await download(
    name,
    `${lab.directory}/warc/${name.split("/").at(-1)}`,
  );
  const sizes: number[] = [];
  const counts: number[] = [];
  const times: number[] = [];
  let records = 0;
  let sameSite = 0;
  let found = 0;
  const known = new Set<string>();
  let repeats = 0;
  const repeatShares: { pages: number; links: number; seenBefore: number }[] =
    [];
  for await (const record of warcRecords(file)) {
    records++;
    if (record.type !== "response") continue;
    const response = httpResponse(record.block);
    if (
      !response ||
      response.status !== 200 ||
      !response.type.startsWith("text/html")
    )
      continue;
    const started = performance.now();
    const list = await links(response.body, record.target);
    times.push(performance.now() - started);
    sizes.push(response.body.length);
    counts.push(list.length);
    const site = siteOf(record.target);
    for (const link of list) {
      found++;
      if (siteOf(link) === site) sameSite++;
      if (known.has(link)) repeats++;
      else known.add(link);
    }
    if (CHECKPOINTS.includes(sizes.length)) {
      repeatShares.push({
        pages: sizes.length,
        links: found,
        seenBefore: round(repeats / found, 3),
      });
    }
  }
  repeatShares.push({
    pages: sizes.length,
    links: found,
    seenBefore: round(repeats / found, 3),
  });
  const meanMs = times.reduce((a, b) => a + b, 0) / times.length;
  const sort = (list: number[]) => [...list].sort((a, b) => a - b);
  const [bySize, byCount, byTime] = [sort(sizes), sort(counts), sort(times)];
  return {
    file: name,
    records,
    htmlPages: sizes.length,
    htmlBytes: {
      median: percentile(bySize, 0.5),
      p90: percentile(bySize, 0.9),
      mean: round(mean(sizes)),
    },
    links: {
      median: percentile(byCount, 0.5),
      p90: percentile(byCount, 0.9),
      mean: round(mean(counts), 1),
    },
    sameSiteShare: round(sameSite / found, 3),
    findMs: {
      median: round(percentile(byTime, 0.5), 3),
      p99: round(percentile(byTime, 0.99), 2),
      mean: round(meanMs, 3),
    },
    /** Cores that finding links takes at the question's rate, from the mean time per page. */
    coresAtTarget: round((meanMs * PAGES_PER_SECOND) / 1000, 2),
    repeatShares,
  };
}

const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
