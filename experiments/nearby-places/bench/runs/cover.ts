import {
  distanceFrom,
  distanceToRectangle,
  type Point,
  rectanglesAround,
} from "../../src/geo";
import { toDegrees } from "../../src/place";
import type { CellRange, Grid } from "../../src/grid";
import type { Snapshot } from "../../src/snapshot";
import { CITIES } from "../areas";
import type { Lab } from "../lab";

const RADII = [1000, 2000, 5000];
const LENGTHS = [5, 6];
const SEARCHES = 500;
const PAGE = 20;
/** Searches count for a city when they start this near to its centre. */
const CITY_M = 15_000;

/** What a search of nine cells, the searcher's and those around it, does not see. */
export async function cover(lab: Lab) {
  const centers = {
    Singapore: near(lab, CITIES.Singapore!),
    Helsinki: near(lab, CITIES.Helsinki!),
    World: lab.queries.slice(0, SEARCHES),
  };
  const results = [];
  for (const geohashLength of LENGTHS) {
    const snapshot = await lab.openSnapshot("real", geohashLength);
    for (const [area, points] of Object.entries(centers))
      for (const radius of RADII)
        results.push({
          geohashLength,
          area,
          searches: points.length,
          radius,
          ...nineCells(snapshot, points, radius),
        });
  }
  return results;
}

function near(lab: Lab, center: Point): Point[] {
  const metres = distanceFrom(center);
  return lab.queries
    .filter(({ lat, lng }) => metres(lat, lng) < CITY_M)
    .slice(0, SEARCHES);
}

function nineCells(snapshot: Snapshot, points: Point[], radius: number) {
  let places = 0;
  let missed = 0;
  let wrongPages = 0;
  const touched: number[] = [];
  for (const point of points) {
    const { inside, outside } = placesAround(snapshot, point, radius);
    places += inside.length + outside.length;
    missed += outside.length;
    // The first page is wrong when a missed place is nearer than its last one.
    const last = inside.sort((a, b) => a - b)[PAGE - 1] ?? Infinity;
    if (outside.some((distance) => distance < last)) wrongPages++;
    touched.push(cellsTouched(snapshot.grid, point, radius));
  }
  return {
    missedPlaces: missed / places,
    wrongFirstPages: wrongPages / points.length,
    cellsTouched: { min: Math.min(...touched), max: Math.max(...touched) },
  };
}

/** Distances of the places in the circle, inside and outside the nine cells. */
function placesAround(snapshot: Snapshot, point: Point, radius: number) {
  const { grid, columns } = snapshot;
  const own = grid.touching({
    south: point.lat,
    north: point.lat,
    west: point.lng,
    east: point.lng,
  });
  const isNear = (row: number, column: number) => {
    const across = Math.abs(column - own.firstColumn);
    return (
      Math.abs(row - own.firstRow) <= 1 &&
      Math.min(across, grid.columns - across) <= 1
    );
  };
  const metres = distanceFrom(point);
  const inside: number[] = [];
  const outside: number[] = [];
  for (const rectangle of rectanglesAround(point, radius))
    for (const cell of snapshot.cells(grid.touching(rectangle)))
      for (let at = cell.start; at < cell.end; at++) {
        const distance = metres(
          toDegrees(columns.lat[at]!),
          toDegrees(columns.lng[at]!),
        );
        if (distance <= radius)
          (isNear(cell.row, cell.column) ? inside : outside).push(distance);
      }
  return { inside, outside };
}

/** Cells that the circle touches, with places in them or not. */
function cellsTouched(grid: Grid, point: Point, radius: number): number {
  const touches = (row: number, column: number) =>
    distanceToRectangle(point, grid.rectangle(row, column)) <= radius;
  return rectanglesAround(point, radius)
    .flatMap((rectangle) => [...everyCell(grid.touching(rectangle))])
    .filter(([row, column]) => touches(row, column)).length;
}

function* everyCell(range: CellRange): Generator<[number, number]> {
  for (let row = range.firstRow; row <= range.lastRow; row++)
    for (let column = range.firstColumn; column <= range.lastColumn; column++)
      yield [row, column];
}
