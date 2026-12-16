import { LONGEST_STORED } from "../src/suggest";
import type { Lab } from "./lab";

/** Searches drawn as often as people made them, so a popular one comes up often. */
export const SAMPLE = 200_000;

export interface Typed {
  q: string;
  length: number;
  /** Letters typed before the search shows in its list, or the whole search when it never does. */
  letters: number;
}

/** A repeatable sample of the day's searches, each with the letters it takes to reach it. */
export async function typedSample(lab: Lab): Promise<Typed[]> {
  await lab.ensureBuilt();
  const rows = await lab.sql.begin(async (sql) => {
    await sql`SELECT setseed(0.42)`;
    return sql`
      WITH drawn AS (SELECT q FROM searches ORDER BY -ln(1 - random()) / n LIMIT ${SAMPLE})
      SELECT d.q, length(d.q) AS length,
        coalesce((
          SELECT min(l) FROM generate_series(1, least(length(d.q), ${LONGEST_STORED})) l
          JOIN suggestions g ON g.prefix = left(d.q, l)
          WHERE d.q = ANY (g.top)), length(d.q)) AS letters
      FROM drawn d`;
  });
  return rows.map((row: { q: string; length: number; letters: number }) => ({
    q: row.q,
    length: Number(row.length),
    letters: Number(row.letters),
  }));
}

/** Every beginning a box would ask for if it asked on each key. */
export function* askedPrefixes(sample: Typed[]): Generator<string> {
  for (const { q, letters } of sample) {
    const chars = [...q];
    for (let l = 1; l <= letters; l++) yield chars.slice(0, l).join("");
  }
}
