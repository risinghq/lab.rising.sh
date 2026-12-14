import { seeded } from "@lab/bench-kit/random";
import { assign } from "../../src/assign";
import type { Point } from "../../src/positions";

const SIDE_METRES = 10_000;
/** Streets are longer than the straight line, and a car in a town is slow. */
const ROAD_FACTOR = 1.3;
const METRES_A_SECOND = 7;
const RIDE_SECONDS = 480;
/** A rider who has no driver after this goes home. */
const PATIENCE_SECONDS = 600;
const STEP = 0.5;
const SECONDS = 3600;

interface Rider extends Point {
  askedAt: number;
}

interface Driver extends Point {
  freeAt: number;
}

interface Demand {
  drivers: number;
  /** Riders a second at this second. */
  rate: (second: number) => number;
  /** All riders stand at one gate. */
  oneGate?: boolean;
}

const demands: Record<string, Demand> = {
  "a quiet town": { drivers: 150, rate: () => 0.05 },
  "about as many drivers as riders": { drivers: 150, rate: () => 0.19 },
  "2,000 riders after a concert": { drivers: 150, rate: (second) => (second < 300 ? 2000 / 300 : 0), oneGate: true },
};

/** Takes riders and drivers who are free now, and says who drives whom. */
type Way = { everySeconds: number; match: (riders: Rider[], drivers: Driver[]) => [Rider, Driver][] };

const ways: Record<string, Way> = {
  "each rider at once, the nearest": { everySeconds: STEP, match: nearestInTurn },
  "each 2 s, least in total": { everySeconds: 2, match: leastInTotal },
  "each 10 s, least in total": { everySeconds: 10, match: leastInTotal },
  "each 2 s, the longest waiting, then least in total": { everySeconds: 2, match: oldestThenLeast },
};

/** One hour of a town, in simulated time. */
export async function concert() {
  const results: Record<string, Record<string, object>> = {};
  for (const [name, demand] of Object.entries(demands)) {
    results[name] = {};
    for (const [way, how] of Object.entries(ways)) results[name][way] = hour(demand, how);
  }
  return results;
}

function hour({ drivers: count, rate, oneGate }: Demand, { everySeconds, match }: Way) {
  const random = seeded(17);
  const somewhere = (): Point => ({ x: random() * SIDE_METRES, y: random() * SIDE_METRES });
  const drivers: Driver[] = Array.from({ length: count }, () => ({ ...somewhere(), freeAt: 0 }));
  const arrivals = riders(rate, oneGate ?? false);
  let waiting: Rider[] = [];
  let next = 0;
  let gone = 0;
  let overtaken = 0;
  const waits: number[] = [];
  const drives: number[] = [];
  let lastMatch = -Infinity;
  for (let now = 0; now < SECONDS; now += STEP) {
    while (next < arrivals.length && arrivals[next]!.askedAt <= now) waiting.push(arrivals[next++]!);
    const before = waiting.length;
    waiting = waiting.filter(({ askedAt }) => now - askedAt < PATIENCE_SECONDS);
    gone += before - waiting.length;
    if (now - lastMatch < everySeconds) continue;
    lastMatch = now;
    const pairs = match(waiting, drivers.filter(({ freeAt }) => freeAt <= now));
    for (const [rider, driver] of pairs) {
      const drive = seconds(rider, driver);
      waits.push(now - rider.askedAt + drive);
      drives.push(drive);
      Object.assign(driver, somewhere(), { freeAt: now + drive + RIDE_SECONDS });
    }
    const served = new Set(pairs.map(([rider]) => rider));
    const left = waiting.filter((rider) => !served.has(rider));
    // Somebody who asked later has a driver now, and they have none.
    const newest = Math.max(...pairs.map(([rider]) => rider.askedAt));
    overtaken += left.filter((rider) => rider.askedAt < newest).length > 0 ? 1 : 0;
    waiting = left;
  }
  waits.sort((a, b) => a - b);
  return {
    riders: arrivals.length,
    served: waits.length,
    wentHome: gone,
    meanWait: mean(waits),
    p99Wait: waits[Math.floor(waits.length * 0.99)]!,
    meanDrive: mean(drives),
    roundsThatOvertook: overtaken,
  };
}

/** The same riders for every way. */
function riders(rate: Demand["rate"], oneGate: boolean): Rider[] {
  const random = seeded(19);
  const all: Rider[] = [];
  for (let now = 0; now < SECONDS; now += STEP / 5)
    if (random() < rate(now) * (STEP / 5)) {
      const spread = oneGate ? 300 : SIDE_METRES;
      const corner = (SIDE_METRES - spread) / 2;
      all.push({ x: corner + random() * spread, y: corner + random() * spread, askedAt: now });
    }
  return all;
}

function nearestInTurn(riders: Rider[], drivers: Driver[]): [Rider, Driver][] {
  const left = new Set(drivers);
  const pairs: [Rider, Driver][] = [];
  for (const rider of riders) {
    if (left.size === 0) break;
    const driver = [...left].reduce((a, b) => (seconds(rider, b) < seconds(rider, a) ? b : a));
    left.delete(driver);
    pairs.push([rider, driver]);
  }
  return pairs;
}

function leastInTotal(riders: Rider[], drivers: Driver[]): [Rider, Driver][] {
  if (riders.length <= drivers.length)
    return assign(riders.length, drivers.length, (r, d) => seconds(riders[r]!, drivers[d]!)).map((d, r) => [riders[r]!, drivers[d]!]);
  return assign(drivers.length, riders.length, (d, r) => seconds(riders[r]!, drivers[d]!)).map((r, d) => [riders[r]!, drivers[d]!]);
}

function oldestThenLeast(riders: Rider[], drivers: Driver[]): [Rider, Driver][] {
  return leastInTotal(riders.slice(0, drivers.length), drivers);
}

const seconds = (a: Point, b: Point) => (Math.hypot(a.x - b.x, a.y - b.y) * ROAD_FACTOR) / METRES_A_SECOND;
const mean = (all: number[]) => all.reduce((a, b) => a + b, 0) / all.length;
