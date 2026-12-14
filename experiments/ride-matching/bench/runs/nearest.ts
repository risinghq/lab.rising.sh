import { seeded } from "@lab/bench-kit/random";
import { type Point, Positions } from "../../src/positions";

const SIDE_METRES = 20_000;
const SEARCHES = 2000;
const WANTED = 20;

/** Are the 3 by 3 cells around a rider enough to find the nearest 20? */
export async function nearest() {
  const cells: Record<string, object> = {};
  for (const perKm2 of [2, 20, 100])
    for (const cellMetres of [250, 500, 1000, 2000]) {
      const { index, riders } = town(perKm2, cellMetres, 1);
      let complete = 0;
      let first = 0;
      let found = 0;
      for (const rider of riders) {
        const right = index.nearest(rider, WANTED, 0);
        const nine = index.nearestInNine(rider, WANTED, 0);
        found += nine.length;
        if (nine[0]?.driver === right[0]?.driver) first++;
        if (nine.length === right.length && nine.every(({ driver }, n) => driver === right[n]!.driver)) complete++;
      }
      cells[`${perKm2} a km², cells of ${cellMetres} m`] = {
        nearestIsRight: first / SEARCHES,
        allRight: complete / SEARCHES,
        found: found / SEARCHES,
        nineUs: micros(() => riders.forEach((rider) => index.nearestInNine(rider, WANTED, 0))),
        ringsUs: micros(() => riders.forEach((rider) => index.nearest(rider, WANTED, 0))),
      };
    }

  /** If the index holds no state, most of the nearest 20 have a rider already. */
  const unknownState: Record<string, object> = {};
  for (const busy of [0.5, 0.8, 0.95]) {
    const { index, riders, isFree } = town(20, 1000, 1 - busy);
    const free = riders.map((rider) => index.nearest(rider, WANTED, 0, false).filter(({ driver }) => isFree[driver]).length);
    unknownState[`${busy * 100}% busy`] = {
      freeOfTwenty: free.reduce((a, b) => a + b, 0) / SEARCHES,
      noneFree: free.filter((count) => count === 0).length / SEARCHES,
    };
  }
  return { cells, unknownState };
}

function town(perKm2: number, cellMetres: number, freeShare: number) {
  const random = seeded(11);
  const drivers = perKm2 * (SIDE_METRES / 1000) ** 2;
  const index = new Positions({ drivers, sideMetres: SIDE_METRES, cellMetres, oldMs: 15_000, reachMetres: SIDE_METRES });
  const isFree = Array.from({ length: drivers }, () => random() < freeShare);
  isFree.forEach((free, driver) => index.put(driver, random() * SIDE_METRES, random() * SIDE_METRES, free, 0));
  const riders: Point[] = Array.from({ length: SEARCHES }, () => ({ x: random() * SIDE_METRES, y: random() * SIDE_METRES }));
  return { index, riders, isFree };
}

function micros(searchAll: () => void): number {
  searchAll();
  const from = performance.now();
  searchAll();
  return ((performance.now() - from) * 1000) / SEARCHES;
}
