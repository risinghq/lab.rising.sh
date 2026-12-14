import type { SQL } from "bun";
import { Rides, type Seconds, type Turn } from "../src/rides";

/** The way to compare with: the end of an offer is a timer in the server, and the row does not hold it. */
export class RidesWithTimers extends Rides {
  constructor(
    private readonly all: SQL,
    private readonly limits: Seconds,
  ) {
    super(all, limits);
  }

  override async take(most: number): Promise<Turn[]> {
    const turns = await super.take(most);
    await Promise.all(turns.map(({ ride, turn }) => this.forget(ride, turn)));
    return turns;
  }

  override async offer(turn: Pick<Turn, "ride" | "turn">, driver: number): Promise<boolean> {
    const made = await super.offer(turn, driver);
    if (!made) return false;
    await this.forget(turn.ride, turn.turn);
    setTimeout(() => void this.next(turn), this.limits.offer * 1000);
    return true;
  }

  /** A driver who said no has put `look_at` to now already. */
  private async forget(ride: number, turn: number): Promise<void> {
    await this.all`
      UPDATE rides SET look_at = 'infinity' WHERE id = ${ride} AND turn = ${turn} AND state = 'searching' AND look_at > now()`;
  }

  private async next({ ride, turn }: Pick<Turn, "ride" | "turn">): Promise<void> {
    await this.all`UPDATE rides SET look_at = now() WHERE id = ${ride} AND turn = ${turn} AND state = 'searching'`;
  }
}
