import { siteOf } from "../../src/links";
import { type Lab, percentile, round } from "../lab";
import { NEWEST } from "../settings";

/** How pages spread over sites, and how fast Common Crawl itself went back to one site. */
export async function sites(lab: Lab) {
  const { indexLines, captures } = await lab.index(NEWEST);
  const times = new Map<string, number[]>();
  let records = 0;
  let pages = 0;
  let recordBytes = 0;
  let first = Infinity;
  let last = 0;
  for await (const capture of captures) {
    records++;
    if (capture.status !== 200 || !capture.filename.includes("/warc/"))
      continue;
    pages++;
    recordBytes += capture.length;
    first = Math.min(first, capture.time);
    last = Math.max(last, capture.time);
    const site = siteOf(capture.url);
    const list = times.get(site);
    if (list) list.push(capture.time);
    else times.set(site, [capture.time]);
  }
  const counts = [...times.entries()].map(([site, list]) => ({
    site,
    pages: list.length,
  }));
  counts.sort((a, b) => b.pages - a.pages);
  const sorted = counts.map((c) => c.pages).reverse();
  const topPercent = counts.slice(
    0,
    Math.max(1, Math.ceil(counts.length / 100)),
  );
  const days = (last - first) / 86_400_000;
  const pagesInCrawl = (indexLines * pages) / records;
  return {
    records,
    pages,
    sites: counts.length,
    meanRecordBytes: round(recordBytes / pages),
    pagesPerSite: {
      median: percentile(sorted, 0.5),
      p90: percentile(sorted, 0.9),
      p99: percentile(sorted, 0.99),
      max: sorted.at(-1)!,
    },
    sitesWithOnePage: sorted.filter((n) => n === 1).length,
    topPercentShare: round(
      topPercent.reduce((sum, c) => sum + c.pages, 0) / pages,
      3,
    ),
    biggest: counts.slice(0, 10),
    gaps: gaps(times),
    wholeCrawl: {
      indexLines,
      pages: Math.round(pagesInCrawl),
      days: round(days, 1),
      pagesPerSecond: Math.round(pagesInCrawl / (days * 86_400)),
    },
  };
}

/** The usual time between two fetches of one site, for sites with at least 100 pages. */
function gaps(times: Map<string, number[]>) {
  const medians: number[] = [];
  for (const list of times.values()) {
    if (list.length < 100) continue;
    list.sort((a, b) => a - b);
    const between = list.slice(1).map((t, i) => t - list[i]!);
    between.sort((a, b) => a - b);
    medians.push(percentile(between, 0.5) / 1000);
  }
  medians.sort((a, b) => a - b);
  return {
    sites: medians.length,
    medianSeconds: medians.length ? percentile(medians, 0.5) : null,
    p10Seconds: medians.length ? percentile(medians, 0.1) : null,
    p90Seconds: medians.length ? percentile(medians, 0.9) : null,
  };
}
