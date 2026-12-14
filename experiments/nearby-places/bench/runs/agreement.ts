import { Changes } from "../../src/changes";
import { PlaceIndex, type Query } from "../../src/search";
import { GEOHASH_LENGTH, type Lab } from "../lab";
import { type Form, searchPostgis, statement } from "../postgis-search";
import { LIMIT } from "../queries";

const SEARCHES = 500;
const FORMS: Form[] = ["sorted", "index-order"];
/** Two answers agree when their distances do. Places at one spot may swap. */
const SAME_M = 0.1;

/** Checks that PostGIS and the index answer alike, and keeps the plans PostGIS chose. */
export async function agreement(lab: Lab) {
  const snapshot = await lab.openSnapshot("real", GEOHASH_LENGTH);
  const index = new PlaceIndex(snapshot, new Changes());
  const queries: Query[] = lab.queries
    .slice(0, SEARCHES)
    .map(({ lat, lng, radius, category }) => ({
      center: { lat, lng },
      radius,
      category:
        category === null
          ? null
          : snapshot.manifest.categories.indexOf(category),
      limit: LIMIT,
      after: null,
    }));
  await lab.postgres.postgis();
  return lab.postgres.server.query("postgis", async (sql) => {
    const results = [];
    for (const form of FORMS) {
      let same = 0;
      for (const query of queries) {
        const expected = index.search(query).places;
        const { places } = await searchPostgis(sql, form, query);
        const agrees =
          places.length === expected.length &&
          places.every(
            ({ distance }, at) =>
              Math.abs(distance - expected[at]!.distance) < SAME_M,
          );
        if (agrees) same++;
      }
      const plan: [string][] = await sql
        .unsafe(`EXPLAIN (ANALYZE, BUFFERS) ${statement(form, false)}`, [
          103.85,
          1.3,
          5000,
          LIMIT,
        ])
        .values();
      results.push({
        form,
        searches: SEARCHES,
        same,
        planInSingapore: plan.map(([line]) => line),
      });
    }
    return results;
  });
}
