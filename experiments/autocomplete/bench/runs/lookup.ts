import { liveTop, LONGEST_STORED, SHOWN, storedTop } from "../../src/suggest";
import { median, numbers, type Lab } from "../lab";

const TRIES = 20;

/** The lists made each night, against counting the matches on every key. */
export async function lookup(lab: Lab) {
  const filled = await lab.fill();
  const built = await lab.build();
  const beginnings: Record<string, object> = {};
  for (const length of [1, 2, 3, 4, 6]) {
    const [row] = await lab.sql`
      SELECT left(q, ${length}) AS prefix, count(*)::bigint AS matches FROM searches
      WHERE length(q) >= ${length} GROUP BY 1 ORDER BY 2 DESC LIMIT 1`;
    beginnings[`busiest of ${length}`] = await timed(lab, row.prefix);
  }
  beginnings.ca = await timed(lab, "ca");
  const [long] = await lab.sql`
    SELECT left(q, ${LONGEST_STORED + 5}) AS prefix FROM searches WHERE length(q) > ${LONGEST_STORED + 5}
    GROUP BY 1 ORDER BY count(*) DESC LIMIT 1`;
  beginnings[`busiest of ${LONGEST_STORED + 5}`] = await timed(lab, long.prefix);
  const [entry] = await lab.sql`
    SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY counts[${SHOWN}]) AS "medianFifth",
      min(counts[${SHOWN}]) AS "leastFifth"
    FROM suggestions WHERE length(prefix) <= 2 AND cardinality(counts) = ${SHOWN}`;
  return { filled, built, beginnings, toEnterAShortList: numbers(entry) };
}

/** How many searches start with `prefix`, and the median time of each way to list them. */
async function timed(lab: Lab, prefix: string) {
  const [row] = await lab.sql`
    SELECT count(*)::bigint AS matches FROM searches WHERE q >= ${prefix} AND q < ${prefix} || chr(1114111)`;
  const live: number[] = [];
  const stored: number[] = [];
  let shown: { q: string; n: number }[] = [];
  for (let i = 0; i < TRIES; i++) {
    let started = performance.now();
    await liveTop(lab.sql, prefix);
    live.push(performance.now() - started);
    started = performance.now();
    shown = await storedTop(lab.sql, prefix);
    stored.push(performance.now() - started);
  }
  const same = JSON.stringify(shown) === JSON.stringify(await liveTop(lab.sql, prefix));
  return {
    prefix,
    matches: Number(row.matches),
    liveMs: median(live),
    storedMs: median(stored),
    sameList: same,
    fifthCount: shown[SHOWN - 1]?.n ?? null,
  };
}
