import { seeded } from "@lab/bench-kit/random";
import type { Point } from "../src/positions";
import { DRIVERS, MAP } from "./lab";

/** About 36 km an hour for four seconds. */
const STEP_METRES = 40;

/** Drivers who move about the map. Their positions fit the messages that their phones send. */
export class Fleet {
  readonly x = new Float32Array(DRIVERS);
  readonly y = new Float32Array(DRIVERS);
  private readonly random = seeded(7);

  constructor() {
    for (let driver = 0; driver < DRIVERS; driver++) {
      const { x, y } = this.somewhere();
      this.x[driver] = x;
      this.y[driver] = y;
    }
  }

  somewhere(): Point {
    return { x: this.random() * MAP.sideMetres, y: this.random() * MAP.sideMetres };
  }

  move(driver: number): void {
    this.x[driver] = this.inside(this.x[driver]! + (this.random() - 0.5) * 2 * STEP_METRES);
    this.y[driver] = this.inside(this.y[driver]! + (this.random() - 0.5) * 2 * STEP_METRES);
  }

  private inside(metres: number): number {
    return Math.min(MAP.sideMetres - 1, Math.max(0, metres));
  }
}
