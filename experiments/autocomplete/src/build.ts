import type { SQL } from "bun";
import { LONGEST_STORED, SHOWN } from "./suggest";

const TOP = `(array_agg(q ORDER BY n DESC, q))[1:${SHOWN}] AS top, (array_agg(n ORDER BY n DESC, q))[1:${SHOWN}] AS counts`;

/**
 * Makes every stored list, from the longest beginnings to the shortest. The best five
 * under "ca" are among the best five under each "ca?" and the search "ca" itself, so
 * each level reads only the level below it.
 */
export async function buildSuggestions(sql: SQL): Promise<void> {
  await sql`TRUNCATE suggestions`;
  await sql.unsafe("DROP TABLE IF EXISTS level, below");
  await sql.unsafe(`
    CREATE UNLOGGED TABLE level AS
    SELECT prefix, ${TOP}
    FROM (SELECT left(q, ${LONGEST_STORED}) AS prefix, q, n FROM searches WHERE length(q) >= ${LONGEST_STORED}) s
    GROUP BY prefix`);
  for (let length = LONGEST_STORED - 1; length >= 0; length--) {
    await sql.unsafe("INSERT INTO suggestions SELECT * FROM level");
    if (length === 0) break;
    await sql.unsafe("ALTER TABLE level RENAME TO below");
    await sql.unsafe(`
      CREATE UNLOGGED TABLE level AS
      SELECT prefix, ${TOP}
      FROM (
        SELECT left(b.prefix, ${length}) AS prefix, c.q, c.n FROM below b, unnest(b.top, b.counts) AS c(q, n)
        UNION ALL
        SELECT q, q, n FROM searches WHERE length(q) = ${length}
      ) s
      GROUP BY prefix`);
    await sql.unsafe("DROP TABLE below");
  }
  await sql.unsafe("DROP TABLE level");
  await sql.unsafe("VACUUM ANALYZE suggestions");
}
