import type { Near, Point, Positions } from "./positions";
import type { Rides, Turn } from "./rides";

export interface MatcherOptions {
  rides: Rides;
  positions: Positions;
  /** Puts the drivers in the order of their minutes by road. */
  byRoad: (from: Point, near: Near[]) => Promise<Near[]>;
  /** Tells the driver's phone. */
  tell: (driver: number, ride: number) => void;
}

/** The nearest by straight line whose minutes by road we ask for. */
const CANDIDATES = 20;
const RIDES_AT_ONCE = 50;
/** How long a ride waits when nobody near is free. */
const NOBODY_NEAR_MS = 1000;

/** Finds the next driver for every ride that needs one. Any number of servers may run one. */
export class Matcher {
  /** Offers that found the driver taken. */
  conflicts = 0;

  constructor(private readonly options: MatcherOptions) {}

  /** One look at the table. Returns how many rides it found there. */
  async look(): Promise<number> {
    const turns = await this.options.rides.take(RIDES_AT_ONCE);
    await Promise.all(turns.map((turn) => this.findDriver(turn)));
    return turns.length;
  }

  private async findDriver(turn: Turn): Promise<void> {
    const { rides, positions, byRoad, tell } = this.options;
    const asked = new Set(turn.alreadyAsked);
    const near = positions.nearest(turn, CANDIDATES + asked.size, Date.now()).filter(({ driver }) => !asked.has(driver));
    for (const { driver } of await byRoad(turn, near)) {
      if (await rides.offer(turn, driver)) return tell(driver, turn.ride);
      this.conflicts++;
    }
    await rides.lookAgain(turn, NOBODY_NEAR_MS);
  }
}
