import type { SQL } from "bun";

export interface Suggestion {
  q: string;
  n: number;
}

/** Each list holds this many. */
export const SHOWN = 5;

/** A beginning longer than this has no stored list; the few searches under it are sorted live. */
export const LONGEST_STORED = 20;

/** Every search that begins with the prefix, sorted by count when it is asked. */
export async function liveTop(sql: SQL, prefix: string): Promise<Suggestion[]> {
  const rows = await sql`
    SELECT q, n FROM searches WHERE q >= ${prefix} AND q < ${prefix} || chr(1114111)
    ORDER BY n DESC, q LIMIT ${SHOWN}`;
  return rows.map(suggestion);
}

/** The list made last night for this beginning. */
export async function storedTop(sql: SQL, prefix: string): Promise<Suggestion[]> {
  if ([...prefix].length > LONGEST_STORED) return liveTop(sql, prefix);
  const [row] = await sql`SELECT top, counts FROM suggestions WHERE prefix = ${prefix}`;
  if (!row) return [];
  return (row.top as string[]).map((q, i) => ({ q, n: Number(row.counts[i]) }));
}

/** Searches of the last hour that begin with the prefix. */
export async function risersFor(sql: SQL, prefix: string): Promise<Suggestion[]> {
  const rows = await sql`
    SELECT q, n FROM risers WHERE q >= ${prefix} AND q < ${prefix} || chr(1114111)
    ORDER BY n DESC, q LIMIT ${SHOWN}`;
  return rows.map(suggestion);
}

/**
 * Last night's list with the risers of the last hour mixed in. An hour's count is
 * weighed as if the whole day went like that hour, so a search that is busy now
 * goes above one that was busy all day.
 */
export function mix(night: Suggestion[], hour: Suggestion[]): Suggestion[] {
  const best = new Map<string, number>();
  for (const { q, n } of night) best.set(q, n);
  for (const { q, n } of hour) best.set(q, Math.max(best.get(q) ?? 0, n * 24));
  return [...best]
    .map(([q, n]) => ({ q, n }))
    .sort((a, b) => b.n - a.n || (a.q < b.q ? -1 : 1))
    .slice(0, SHOWN);
}

const suggestion = (row: { q: string; n: string | number }): Suggestion => ({ q: row.q, n: Number(row.n) });
