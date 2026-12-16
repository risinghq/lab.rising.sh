import { countRisers } from "../../src/risers";
import { mix, risersFor, SHOWN, storedTop } from "../../src/suggest";
import { NOW_LABEL, type Lab } from "../lab";

const TOP_RISERS = 10;

/** Counting the last hour apart, and how soon its risers show with and without it. */
export async function trending(lab: Lab) {
  await lab.ensureBuilt();
  const started = performance.now();
  const risers = await countRisers(lab.sql, NOW_LABEL);
  const countSeconds = Number(((performance.now() - started) / 1000).toFixed(2));
  const [hour] = await lab.sql`SELECT count(*)::bigint AS searches, sum(n)::bigint AS views FROM views WHERE hour = ${NOW_LABEL}`;
  const top = await lab.sql`
    SELECT r.q, r.n AS "lastHour", coalesce(s.n, 0)::bigint AS "day" FROM risers r LEFT JOIN searches s USING (q)
    ORDER BY r.n DESC LIMIT ${TOP_RISERS}`;
  const shown = [];
  for (const row of top) {
    shown.push({
      q: row.q,
      lastHour: Number(row.lastHour),
      day: Number(row.day),
      lettersNightly: await firstShown(row.q, (p) => storedTop(lab.sql, p)),
      lettersMixed: await firstShown(row.q, async (p) => mix(await storedTop(lab.sql, p), await risersFor(lab.sql, p))),
    });
  }
  return { hourSearches: Number(hour.searches), hourViews: Number(hour.views), risers, countSeconds, shown };
}

/** The letters typed before `q` is in the list, or null when it never is. */
async function firstShown(q: string, list: (prefix: string) => Promise<{ q: string }[]>): Promise<number | null> {
  const chars = [...q];
  for (let l = 1; l <= chars.length; l++) {
    const shown = await list(chars.slice(0, l).join(""));
    if (shown.slice(0, SHOWN).some((s) => s.q === q)) return l;
  }
  return null;
}
