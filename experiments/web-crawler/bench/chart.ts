/** Draws the findings from results.json as the SVGs that the README and the lesson embed. */

import { barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";
import { PAGES, PAGES_PER_SECOND, WEB } from "./settings";

const sitting = results.sittings[0]!;
const { seen, crawl, change } = sitting;
const billion = 1e9;
const gb = (bytes: number) =>
  `${(bytes / 1e9).toLocaleString("en", { maximumFractionDigits: bytes < 1e10 ? 2 : 0 })} GB`;
const percent = (share: number) => `${Math.round(share * 100)}%`;

const postgresBytesPerRow =
  (seen.postgres.tableBytes + seen.postgres.indexBytes) / seen.postgres.rows;
const memory = barChart({
  title: `A Bloom filter holds a billion addresses in ${gb(seen.bloom.bytes)}`,
  subtitle: "Bytes to remember a billion addresses, four ways",
  description:
    "A set of the addresses themselves needs a large machine. A table of 64-bit fingerprints is exact up to a hash and needs an eighth of that. A Bloom filter needs a fourteenth of the table, and wrongly says seen for about one new address in a hundred.",
  bars: [
    {
      label: "set of the addresses",
      value: seen.real.setBytesPerAddress * billion,
      said: gb(seen.real.setBytesPerAddress * billion),
    },
    {
      label: "Postgres, one row each",
      value: postgresBytesPerRow * billion,
      said: gb(postgresBytesPerRow * billion),
    },
    { label: "table of fingerprints", value: seen.fingerprints.bytes, said: gb(seen.fingerprints.bytes) },
    { label: "Bloom filter", value: seen.bloom.bytes, said: gb(seen.bloom.bytes) },
  ],
});

const target = Math.round(PAGES_PER_SECOND);
const rate = barChart({
  title: "Pages a second rise with the pages in progress",
  subtitle: `One crawler process against a made-up web where every page takes ${WEB.delayMs / 1000} s`,
  description: `Each page waits on the network, so the rate is the pages in progress divided by the wait. ${PAGES.toLocaleString("en")} pages in 30 days need ${target} a second.`,
  target: { value: target, label: `${target} a second` },
  bars: crawl.map((run) => ({
    label: `${run.inFlight.toLocaleString("en")} in progress`,
    value: run.pagesPerSecond,
    said: `${Math.round(run.pagesPerSecond).toLocaleString("en")} a second`,
  })),
});

const changes = barChart({
  title: "A page that changed once is likely to change again",
  subtitle: `Pages that changed by the third crawl, of ${change.all.pagesInAllThree.toLocaleString("en")} pages in three crawls of Common Crawl`,
  description:
    "Among pages whose content was the same in the first two crawls, few changed by the third. Among pages that had changed, nearly all changed again.",
  bars: [
    { label: "home pages, changed before", value: change.home.againIfChanged, said: percent(change.home.againIfChanged) },
    { label: "home pages, same before", value: change.home.laterIfSame, said: percent(change.home.laterIfSame) },
    { label: "other pages, changed before", value: change.other.againIfChanged, said: percent(change.other.againIfChanged) },
    { label: "other pages, same before", value: change.other.laterIfSame, said: percent(change.other.laterIfSame) },
  ],
});

await Bun.write(new URL("../charts/memory.svg", import.meta.url), memory);
await Bun.write(new URL("../charts/rate.svg", import.meta.url), rate);
await Bun.write(new URL("../charts/change.svg", import.meta.url), changes);
