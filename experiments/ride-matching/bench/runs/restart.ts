import { seeded } from "@lab/bench-kit/random";
import { type Point, Positions, type PositionsOptions } from "../../src/positions";

const SIDE_METRES = 20_000;
const RIDERS = 5000;

/** What a server misses in the first seconds after a start, when only some drivers have sent. */
export async function restart() {
  const results: Record<string, object> = {};
  for (const perKm2 of [2, 20]) {
    const random = seeded(13);
    const drivers = perKm2 * (SIDE_METRES / 1000) ** 2;
    const options: PositionsOptions = { drivers, sideMetres: SIDE_METRES, cellMetres: 1000, oldMs: 15_000, reachMetres: SIDE_METRES };
    const place = (): Point => ({ x: random() * SIDE_METRES, y: random() * SIDE_METRES });
    // Every app sends each four seconds, and each has a moment of its own.
    const all = Array.from({ length: drivers }, () => ({ ...place(), sendsAt: random() * 4 }));
    const riders = Array.from({ length: RIDERS }, place);
    const full = new Positions(options);
    all.forEach(({ x, y }, driver) => full.put(driver, x, y, true, 0));
    for (const seconds of [0.5, 1, 2, 3, 4]) {
      const fresh = new Positions(options);
      all.forEach(({ x, y, sendsAt }, driver) => sendsAt < seconds && fresh.put(driver, x, y, true, 0));
      const extra = riders.map((rider) => fresh.nearest(rider, 1, 0)[0]!.metres - full.nearest(rider, 1, 0)[0]!.metres);
      results[`${perKm2} a km², after ${seconds} s`] = {
        sameDriver: extra.filter((metres) => metres === 0).length / RIDERS,
        extraMetres: extra.reduce((a, b) => a + b, 0) / RIDERS,
      };
    }
  }
  return results;
}
