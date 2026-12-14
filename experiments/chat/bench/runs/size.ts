import type { Lab } from "../lab";
import { rounded } from "../processes";

/** The bytes of a row and of its part of the indexes. */
export async function size({ sql }: Lab) {
  const result: Record<string, object> = {};
  for (const table of ["messages", "members", "conversations"]) {
    const [row] = await sql.unsafe(`
      SELECT pg_table_size('${table}')::float8 AS table, pg_indexes_size('${table}')::float8 AS indexes,
        (SELECT count(*)::float8 FROM ${table}) AS rows`);
    result[table] = {
      rows: row.rows,
      bytesARow: rounded(row.table / row.rows),
      indexBytesARow: rounded(row.indexes / row.rows),
    };
  }
  return result;
}
