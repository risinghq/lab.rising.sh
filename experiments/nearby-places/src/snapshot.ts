import { openSync, readFileSync, readSync } from "node:fs";
import {
  columnFile,
  type ColumnName,
  COLUMNS,
  type Manifest,
  manifestFile,
  NAME_UNIT,
  namesFile,
} from "./columns";
import { type CellRange, Grid } from "./grid";

type Columns = {
  [Name in ColumnName]: InstanceType<(typeof COLUMNS)[Name]>;
};

/** The places of one occupied cell are at `start` up to, but not including, `end`. */
export interface Cell {
  row: number;
  column: number;
  start: number;
  end: number;
}

/** Every place at one moment, in files that all processes of a machine map and share. */
export class Snapshot {
  readonly grid: Grid;

  private constructor(
    readonly manifest: Manifest,
    readonly columns: Columns,
    private readonly names: number,
  ) {
    this.grid = new Grid(manifest.geohashLength);
  }

  static open(directory: string): Snapshot {
    const manifest = JSON.parse(readFileSync(manifestFile(directory), "utf8"));
    const columns = Object.fromEntries(
      Object.entries(COLUMNS).map(([name, Values]) => {
        const bytes = Bun.mmap(columnFile(directory, name as ColumnName));
        const count = bytes.byteLength / Values.BYTES_PER_ELEMENT;
        return [name, new Values(bytes.buffer, bytes.byteOffset, count)];
      }),
    ) as Columns;
    return new Snapshot(manifest, columns, openSync(namesFile(directory), "r"));
  }

  /** The cells of a range that hold places. */
  *cells(range: CellRange): Generator<Cell> {
    const { rowStarts, cellColumns, cellStarts } = this.columns;
    for (let row = range.firstRow; row <= range.lastRow; row++) {
      const rowEnd = rowStarts[row + 1]!;
      let cell = firstAtLeast(
        cellColumns,
        range.firstColumn,
        rowStarts[row]!,
        rowEnd,
      );
      for (; cell < rowEnd; cell++) {
        const column = cellColumns[cell]!;
        if (column > range.lastColumn) break;
        yield {
          row,
          column,
          start: cellStarts[cell]!,
          end: cellStarts[cell + 1]!,
        };
      }
    }
  }

  name(position: number): string {
    const { nameStarts } = this.columns;
    const start = nameStarts[position]! * NAME_UNIT;
    const bytes = Buffer.allocUnsafe(
      nameStarts[position + 1]! * NAME_UNIT - start,
    );
    readSync(this.names, bytes, 0, bytes.length, start);
    const padded = bytes.at(-1) === 0;
    return bytes.toString("utf8", 0, bytes.length - (padded ? 1 : 0));
  }
}

/** The first position from `low` up to `high` whose value is at least `wanted`. */
function firstAtLeast(
  sorted: Uint32Array,
  wanted: number,
  low: number,
  high: number,
): number {
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (sorted[middle]! < wanted) low = middle + 1;
    else high = middle;
  }
  return low;
}
