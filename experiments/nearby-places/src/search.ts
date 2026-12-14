import type { Changes } from "./changes";
import {
  distanceFrom,
  distanceToRectangle,
  type Point,
  rectanglesAround,
} from "./geo";
import { Nearest, type Position } from "./nearest";
import { toDegrees } from "./place";
import type { Cell, Snapshot } from "./snapshot";

/** Rounding must not make a cell look farther than a place inside it. */
const ROUNDING_M = 0.01;

export interface Query {
  center: Point;
  /** In metres. */
  radius: number;
  category: number | null;
  limit: number;
  /** The last result of the page before this one. */
  after: Position | null;
}

export interface Found extends Position {
  category: number;
  name: string;
}

export interface Answer {
  places: Found[];
  /** How much work the search was. */
  read: { cells: number; places: number };
}

interface Candidate extends Position {
  category: number;
  name: () => string;
}

/** `nearest` reads cells from the searcher outwards and stops early. `all` reads every cell of the circle. */
export type Order = "nearest" | "all";

/** Searches one snapshot and the changes since. */
export class PlaceIndex {
  constructor(
    private readonly snapshot: Snapshot,
    private readonly changes: Changes,
    private readonly order: Order = "nearest",
  ) {}

  search(query: Query): Answer {
    const nearest = new Nearest<Candidate>(query.limit, query.after);
    this.readChanges(query, nearest);
    const read = { cells: 0, places: 0 };
    for (const { start, end, distance } of this.cellsOf(query)) {
      if (this.order === "nearest" && distance > nearest.reach) break;
      this.readCell(query, nearest, start, end);
      read.cells++;
      read.places += end - start;
    }
    const places = nearest.found.map((found) => ({
      ...found,
      name: found.name(),
    }));
    return { places, read };
  }

  private cellsOf({ center, radius }: Query) {
    const cells: (Cell & { distance: number })[] = [];
    const { grid } = this.snapshot;
    for (const rectangle of rectanglesAround(center, radius))
      for (const cell of this.snapshot.cells(grid.touching(rectangle))) {
        const distance =
          distanceToRectangle(center, grid.rectangle(cell.row, cell.column)) -
          ROUNDING_M;
        // The corners of the square hold cells that the circle does not touch.
        if (distance <= radius) cells.push({ ...cell, distance });
      }
    return this.order === "nearest"
      ? cells.sort((a, b) => a.distance - b.distance)
      : cells;
  }

  private readCell(
    { center, radius, category }: Query,
    nearest: Nearest<Candidate>,
    start: number,
    end: number,
  ): void {
    const { columns } = this.snapshot;
    const metres = distanceFrom(center);
    for (let at = start; at < end; at++) {
      if (category !== null && columns.category[at] !== category) continue;
      const distance = metres(
        toDegrees(columns.lat[at]!),
        toDegrees(columns.lng[at]!),
      );
      const id = columns.id[at]!;
      if (distance > radius || !nearest.admits(distance, id)) continue;
      if (this.changes.has(id)) continue;
      nearest.add({
        id,
        distance,
        category: columns.category[at]!,
        name: () => this.snapshot.name(at),
      });
    }
  }

  private readChanges(
    { center, radius, category }: Query,
    nearest: Nearest<Candidate>,
  ): void {
    const metres = distanceFrom(center);
    for (const rectangle of rectanglesAround(center, radius))
      for (const place of this.changes.near(rectangle)) {
        if (category !== null && place.category !== category) continue;
        const distance = metres(toDegrees(place.latE7), toDegrees(place.lngE7));
        if (distance > radius || !nearest.admits(distance, place.id)) continue;
        nearest.add({
          id: place.id,
          distance,
          category: place.category,
          name: () => place.name,
        });
      }
  }
}
