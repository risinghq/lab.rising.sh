import type { SQL } from "bun";
import { Grid } from "./grid";
import type { Change, Place } from "./place";

type Row = [
  id: number,
  latE7: number,
  lngE7: number,
  category: number,
  name: string,
];

const FETCHED = 20_000;

const toPlace = ([id, latE7, lngE7, category, name]: Row): Place => ({
  id,
  latE7,
  lngE7,
  category,
  name,
});

export async function readCategories(sql: SQL): Promise<string[]> {
  const rows = await sql`SELECT name FROM categories ORDER BY id`.values();
  return rows.map(([name]: [string]) => name);
}

/** What the places are now. A place that is gone has no row. */
export async function readPlaces(sql: SQL, ids: number[]): Promise<Change[]> {
  const rows: Row[] = await sql`
    SELECT id, lat_e7, lng_e7, category_id, name
    FROM places WHERE id = ANY(${sql.array(ids, "INT")})
  `.values();
  const places = new Map(rows.map((row) => [row[0], toPlace(row)]));
  return ids.map((id) => ({ id, place: places.get(id) ?? null }));
}

/** Every place, cell by cell, as a snapshot needs them. */
export async function* readAllPlaces(
  sql: SQL,
  geohashLength: number,
): AsyncGenerator<Place> {
  const { rows, columns } = new Grid(geohashLength);
  const reserved = await sql.reserve();
  try {
    await reserved.unsafe(`
      BEGIN;
      DECLARE every_place NO SCROLL CURSOR FOR
      SELECT id, lat_e7, lng_e7, category_id, name FROM places
      ORDER BY
        least((lat_e7 + 900000000::bigint) * ${rows} / 1800000000, ${rows - 1}),
        least((lng_e7 + 1800000000::bigint) * ${columns} / 3600000000, ${columns - 1})
    `);
    while (true) {
      const page: Row[] = await reserved
        .unsafe(`FETCH ${FETCHED} FROM every_place`)
        .values();
      if (!page.length) break;
      for (const row of page) yield toPlace(row);
    }
  } finally {
    await reserved.unsafe("ROLLBACK").catch(() => {});
    reserved.release();
  }
}
