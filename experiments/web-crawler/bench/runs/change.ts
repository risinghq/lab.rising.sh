import { type Lab, round } from "../lab";
import { CRAWLS } from "../settings";

/** A 52-bit hash, so it fits a number and a Map stays small. */
const short = (text: string) =>
  Number(Bun.hash.wyhash(text, 0n) & 0xfffffffffffffn);

/** Each page's content hash in one crawl, by its address. */
async function digests(lab: Lab, crawl: string) {
  const byPage = new Map<number, number>();
  const home = new Set<number>();
  for await (const page of lab.pages(crawl)) {
    const key = short(page.key);
    byPage.set(key, short(page.digest));
    if (page.key.endsWith(")/")) home.add(key);
  }
  return { byPage, home };
}

/**
 * Whether a page that changed between two crawls changes again by the next one more often
 * than a page that stayed the same. That is the bet of refetching by past change rate.
 */
export async function change(lab: Lab) {
  const [before, middle, after] = [
    await digests(lab, CRAWLS[0]),
    await digests(lab, CRAWLS[1]),
    await digests(lab, CRAWLS[2]),
  ];
  const kinds = { all: tally(), home: tally(), other: tally() };
  for (const [key, last] of after.byPage) {
    const first = before.byPage.get(key);
    const second = middle.byPage.get(key);
    if (first === undefined || second === undefined) continue;
    const kind = after.home.has(key) ? kinds.home : kinds.other;
    for (const t of [kinds.all, kind]) {
      t.pages++;
      if (first !== second) {
        t.changed++;
        if (second !== last) t.changedAgain++;
      } else if (second !== last) t.changedLater++;
    }
  }
  return {
    pagesIn: [before.byPage.size, middle.byPage.size, after.byPage.size],
    ...Object.fromEntries(
      Object.entries(kinds).map(([name, t]) => [name, summary(t)]),
    ),
  };
}

const tally = () => ({
  pages: 0,
  changed: 0,
  changedAgain: 0,
  changedLater: 0,
});

function summary(t: ReturnType<typeof tally>) {
  return {
    pagesInAllThree: t.pages,
    changedFirst: round(t.changed / t.pages, 3),
    /** Changed by the third crawl, among pages that changed by the second. */
    againIfChanged: round(t.changedAgain / t.changed, 3),
    /** Changed by the third crawl, among pages that did not change by the second. */
    laterIfSame: round(t.changedLater / (t.pages - t.changed), 3),
  };
}
