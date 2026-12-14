import type { Rectangle } from "./geo";
import { type E7, toE7 } from "./place";

const LAT_SPAN = 180e7;
const LNG_SPAN = 360e7;

/** Rows and columns of cells, both ends included. */
export interface CellRange {
  firstRow: number;
  lastRow: number;
  firstColumn: number;
  lastColumn: number;
}

/** The cells that a geohash of one length draws on the map, numbered from the south-west. */
export class Grid {
  readonly rows: number;
  readonly columns: number;

  constructor(geohashLength: number) {
    const bits = geohashLength * 5;
    this.rows = 2 ** Math.floor(bits / 2);
    this.columns = 2 ** Math.ceil(bits / 2);
  }

  row(lat: E7): number {
    return cell(lat, LAT_SPAN, this.rows);
  }

  column(lng: E7): number {
    return cell(lng, LNG_SPAN, this.columns);
  }

  /** The cells that a rectangle touches. */
  touching({ south, north, west, east }: Rectangle): CellRange {
    return {
      firstRow: this.row(toE7(south)),
      lastRow: this.row(toE7(north)),
      firstColumn: this.column(toE7(west)),
      lastColumn: this.column(toE7(east)),
    };
  }

  rectangle(row: number, column: number): Rectangle {
    const height = 180 / this.rows;
    const width = 360 / this.columns;
    return {
      south: row * height - 90,
      north: (row + 1) * height - 90,
      west: column * width - 180,
      east: (column + 1) * width - 180,
    };
  }
}

/** The last cell keeps the far edge, which has no cell of its own. */
function cell(value: E7, span: number, count: number): number {
  const number = Math.floor(((value + span / 2) * count) / span);
  return Math.min(Math.max(number, 0), count - 1);
}
