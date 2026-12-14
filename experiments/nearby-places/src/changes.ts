import type { Rectangle } from "./geo";
import { Grid } from "./grid";
import type { Change, Place } from "./place";

/** About 5 km at the equator, so the widest search looks at a few dozen cells. */
const GRID = new Grid(5);

/** The places that changed since the snapshot. They replace what the snapshot says. */
export class Changes {
  private readonly places = new Map<number, Place | null>();
  private readonly cells = new Map<number, Set<Place>>();

  get size(): number {
    return this.places.size;
  }

  has(id: number): boolean {
    return this.places.has(id);
  }

  /** Applying a change twice leaves the same places as applying it once. */
  apply({ id, place }: Change): void {
    const old = this.places.get(id);
    if (old) this.cells.get(cellOf(old))!.delete(old);
    this.places.set(id, place);
    if (!place) return;
    const cell = cellOf(place);
    const others = this.cells.get(cell);
    if (others) others.add(place);
    else this.cells.set(cell, new Set([place]));
  }

  *near(rectangle: Rectangle): Generator<Place> {
    const range = GRID.touching(rectangle);
    for (let row = range.firstRow; row <= range.lastRow; row++)
      for (let column = range.firstColumn; column <= range.lastColumn; column++)
        yield* this.cells.get(row * GRID.columns + column) ?? [];
  }
}

const cellOf = ({ latE7, lngE7 }: Place) =>
  GRID.row(latE7) * GRID.columns + GRID.column(lngE7);
