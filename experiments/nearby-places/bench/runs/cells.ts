import { Changes } from "../../src/changes";
import { type Order, PlaceIndex, type Query } from "../../src/search";
import type { Snapshot } from "../../src/snapshot";
import { CITIES } from "../areas";
import type { Lab } from "../lab";
import { LIMIT } from "../queries";
import type { World } from "../world";

const ORDERS: Order[] = ["all", "nearest"];
const RADII = [1000, 5000];
const SEARCHES = 2000;
/** Times that a search of one city runs. The first ones warm up. */
const REPEATS = 50;
const COMMON = "restaurant";
/** A rare category has about this many places in the world. */
const RARE_PLACES = 2000;

const GRIDS: [World, number][] = [
  ["real", 5],
  ["real", 6],
  ["real", 7],
  ["grown", 6],
];

/** One process, one search at a time: how the size of a cell and the order change the work. */
export async function cells(lab: Lab) {
  const results = [];
  for (const [world, geohashLength] of GRIDS) {
    const snapshot = await lab.openSnapshot(world, geohashLength);
    const rare = rareCategory(snapshot);
    for (const order of ORDERS) {
      const index = new PlaceIndex(snapshot, new Changes(), order);
      const about = { world, geohashLength, order };
      for (const radius of RADII)
        for (const withCategory of [false, true])
          results.push({
            ...about,
            area: "World",
            radius,
            category: withCategory ? "as asked" : null,
            ...time(index, sampled(lab, snapshot, radius, withCategory)),
          });
      for (const [area, center] of Object.entries(CITIES))
        for (const category of [null, COMMON, rare]) {
          const query: Query = {
            center,
            radius: 5000,
            category: numberOf(snapshot, category),
            limit: LIMIT,
            after: null,
          };
          results.push({
            ...about,
            area,
            radius: 5000,
            category,
            ...time(index, Array(REPEATS).fill(query)),
          });
        }
    }
  }
  return results;
}

function sampled(
  lab: Lab,
  snapshot: Snapshot,
  radius: number,
  withCategory: boolean,
): Query[] {
  return lab.queries
    .filter(({ category }) => (category !== null) === withCategory)
    .slice(0, SEARCHES)
    .map(({ lat, lng, category }) => ({
      center: { lat, lng },
      radius,
      category: numberOf(snapshot, category),
      limit: LIMIT,
      after: null,
    }));
}

function time(index: PlaceIndex, queries: Query[]) {
  // Once without counting, so that the code is compiled and the pages are mapped.
  for (const query of queries) index.search(query);
  const read = { cells: 0, places: 0 };
  const us = queries
    .map((query) => {
      const started = Bun.nanoseconds();
      const answer = index.search(query);
      const took = (Bun.nanoseconds() - started) / 1000;
      read.cells += answer.read.cells;
      read.places += answer.read.places;
      return took;
    })
    .sort((a, b) => a - b);
  const mean = (total: number) => Math.round(total / queries.length);
  return {
    meanUs: mean(us.reduce((total, value) => total + value, 0)),
    p99Us: Math.round(us[Math.floor(us.length * 0.99)]!),
    cellsRead: mean(read.cells),
    placesRead: mean(read.places),
  };
}

const numberOf = ({ manifest }: Snapshot, category: string | null) =>
  category === null ? null : manifest.categories.indexOf(category);

/** The category whose count is nearest to `RARE_PLACES`. */
function rareCategory({ columns, manifest }: Snapshot): string {
  const counts = new Uint32Array(manifest.categories.length);
  for (const category of columns.category) counts[category]!++;
  const away = [...counts].map((count) => Math.abs(count - RARE_PLACES));
  return manifest.categories[away.indexOf(Math.min(...away))]!;
}
