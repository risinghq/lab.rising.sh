import type { SQL } from "bun";
import type { Answer, Query } from "../src/search";

/**
 * Two ways to ask PostGIS for the nearest places in a circle. `sorted` finds the
 * whole circle and sorts it. `index-order` lets the index return the nearest first.
 * Both measure on a sphere, as the index does.
 */
export type Form = "sorted" | "index-order";

const FORMS: Record<Form, { distance: string; order: string }> = {
  sorted: {
    distance: "ST_Distance(position, center, false)",
    order: "distance, id",
  },
  "index-order": {
    distance: "position <-> center",
    order: "position <-> center",
  },
};

type Row = [id: number, category: number, name: string, distance: number];

/** The statement, with longitude, latitude, radius, limit and maybe a category. */
export function statement(form: Form, withCategory: boolean): string {
  const center = "ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography";
  const { distance, order } = FORMS[form];
  return `
    SELECT id, category_id, name, ${distance} AS distance
    FROM spots
    WHERE ST_DWithin(position, center, $3, false)
      ${withCategory ? "AND category_id = $5" : ""}
    ORDER BY ${order}
    LIMIT $4`.replaceAll("center", center);
}

/** Answers the first page only, which is all that the bench asks for. */
export async function searchPostgis(
  sql: SQL,
  form: Form,
  { center, radius, category, limit }: Query,
): Promise<Answer> {
  const values = [center.lng, center.lat, radius, limit];
  const rows: Row[] = await sql
    .unsafe(
      statement(form, category !== null),
      category === null ? values : [...values, category],
    )
    .values();
  return {
    places: rows.map(([id, category, name, distance]) => ({
      id,
      category,
      name,
      distance,
    })),
    read: { cells: 0, places: 0 },
  };
}
