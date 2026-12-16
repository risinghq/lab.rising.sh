import type { SQL } from "bun";

/** A search rises when its last hour runs at this many times its pace over the day. */
export const RISE = 3;
/** Fewer views than this in an hour is noise, not news. */
export const LEAST_IN_HOUR = 100;

/**
 * Counts one hour of `views` into `risers`: the searches whose hour beat their day's
 * hourly pace RISE times over. A search the day never saw counts as a day of 0.
 */
export async function countRisers(sql: SQL, hour: number): Promise<number> {
  await sql`TRUNCATE risers`;
  const rows = await sql`
    INSERT INTO risers
    SELECT v.q, v.n FROM views v LEFT JOIN searches s USING (q)
    WHERE v.hour = ${hour} AND v.n >= ${LEAST_IN_HOUR} AND v.n * 24 >= ${RISE} * coalesce(s.n, 0)
    RETURNING 1`;
  await sql.unsafe("ANALYZE risers");
  return rows.length;
}
