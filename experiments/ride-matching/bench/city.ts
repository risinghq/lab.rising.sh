import { seeded } from "@lab/bench-kit/random";

const STREET_METRES = 200;
const SIDE = 51;
/** The river runs between these two columns of crossings. */
const WEST_OF_RIVER = 25;
/** One bridge for each 2.4 km. */
const BRIDGE_EACH = 12;
const FIRST_BRIDGE = 7;
const MAIN_STREET_EACH = 5;

/** A town of 10 by 10 km with a street each 200 m, faster main streets, and a river with four bridges. */
export class City {
  readonly crossings = SIDE * SIDE;
  private readonly east = new Float64Array(this.crossings).fill(Infinity);
  private readonly north = new Float64Array(this.crossings).fill(Infinity);

  constructor() {
    const random = seeded(3);
    for (let row = 0; row < SIDE; row++)
      for (let column = 0; column < SIDE; column++) {
        const crossing = row * SIDE + column;
        const bridge = row % BRIDGE_EACH === FIRST_BRIDGE;
        if (column < SIDE - 1 && (column !== WEST_OF_RIVER || bridge))
          this.east[crossing] = seconds(row % MAIN_STREET_EACH === 0 || bridge, random());
        if (row < SIDE - 1) this.north[crossing] = seconds(column % MAIN_STREET_EACH === 0, random());
      }
  }

  metres(a: number, b: number): number {
    return Math.hypot((a % SIDE) - (b % SIDE), Math.floor(a / SIDE) - Math.floor(b / SIDE)) * STREET_METRES;
  }

  /** Less than a kilometre from the water. */
  nearRiver(crossing: number): boolean {
    return Math.abs((crossing % SIDE) - WEST_OF_RIVER - 0.5) < 1000 / STREET_METRES;
  }

  /** The seconds by road from here to every crossing (Dijkstra with a list for each second). */
  secondsFrom(start: number): Float64Array {
    const best = new Float64Array(this.crossings).fill(Infinity);
    best[start] = 0;
    const lists: number[][] = [[start]];
    for (let second = 0; second < lists.length; second++)
      for (const at of lists[second] ?? []) {
        if (Math.floor(best[at]!) !== second) continue;
        for (const [next, cost] of this.streets(at)) {
          const total = best[at]! + cost;
          if (total >= best[next]!) continue;
          best[next] = total;
          (lists[Math.floor(total)] ??= []).push(next);
        }
      }
    return best;
  }

  private *streets(at: number): Generator<[number, number]> {
    const column = at % SIDE;
    if (column < SIDE - 1) yield [at + 1, this.east[at]!];
    if (column > 0) yield [at - 1, this.east[at - 1]!];
    if (at + SIDE < this.crossings) yield [at + SIDE, this.north[at]!];
    if (at >= SIDE) yield [at - SIDE, this.north[at - SIDE]!];
  }
}

/** A small street has 15 to 30 km an hour, a main street 35 to 50. */
function seconds(main: boolean, random: number): number {
  const kmh = (main ? 35 : 15) + random * 15;
  return STREET_METRES / (kmh / 3.6);
}
