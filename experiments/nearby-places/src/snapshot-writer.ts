import {
  closeSync,
  mkdirSync,
  openSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import {
  columnFile,
  type ColumnName,
  COLUMNS,
  type Manifest,
  manifestFile,
  NAME_UNIT,
  namesFile,
} from "./columns";
import { Grid } from "./grid";
import type { Place } from "./place";

const BUFFERED = 1 << 16;

/** Writes a snapshot from places that arrive cell by cell, row by row from the south-west. */
export class SnapshotWriter {
  private readonly grid: Grid;
  private readonly columns: Record<ColumnName, ColumnWriter>;
  private readonly names: NamesWriter;
  private places = 0;
  private cells = 0;
  private row = -1;
  private column = -1;

  constructor(
    private readonly directory: string,
    private readonly about: Omit<Manifest, "places">,
  ) {
    mkdirSync(directory, { recursive: true });
    this.grid = new Grid(about.geohashLength);
    this.columns = Object.fromEntries(
      Object.keys(COLUMNS).map((name) => [
        name,
        new ColumnWriter(directory, name as ColumnName),
      ]),
    ) as Record<ColumnName, ColumnWriter>;
    this.names = new NamesWriter(namesFile(directory));
  }

  add(place: Place): void {
    this.enter(this.grid.row(place.latE7), this.grid.column(place.lngE7));
    this.columns.lat.add(place.latE7);
    this.columns.lng.add(place.lngE7);
    this.columns.id.add(place.id);
    this.columns.category.add(place.category);
    this.columns.nameStarts.add(this.names.add(place.name));
    this.places++;
  }

  finish(): void {
    this.startRowsUpTo(this.grid.rows);
    this.columns.cellStarts.add(this.places);
    this.columns.nameStarts.add(this.names.end);
    for (const column of Object.values(this.columns)) column.close();
    this.names.close();
    // Written last: a directory without a manifest is not a snapshot.
    const manifest: Manifest = { ...this.about, places: this.places };
    writeFileSync(manifestFile(this.directory), JSON.stringify(manifest));
  }

  private enter(row: number, column: number): void {
    if (row === this.row && column === this.column) return;
    if (row < this.row || (row === this.row && column < this.column))
      throw new Error("Places must arrive cell by cell");
    this.startRowsUpTo(row);
    this.column = column;
    this.columns.cellColumns.add(column);
    this.columns.cellStarts.add(this.places);
    this.cells++;
  }

  private startRowsUpTo(row: number): void {
    for (; this.row < row; this.row++) this.columns.rowStarts.add(this.cells);
  }
}

class ColumnWriter {
  private readonly file: number;
  private readonly buffer;
  private used = 0;

  constructor(directory: string, name: ColumnName) {
    this.file = openSync(columnFile(directory, name), "w");
    this.buffer = new COLUMNS[name](BUFFERED);
  }

  add(value: number): void {
    this.buffer[this.used++] = value;
    if (this.used === BUFFERED) this.flush();
  }

  close(): void {
    this.flush();
    closeSync(this.file);
  }

  private flush(): void {
    writeAll(
      this.file,
      new Uint8Array(this.buffer.subarray(0, this.used).slice().buffer),
    );
    this.used = 0;
  }
}

class NamesWriter {
  /** Where the next name starts, in units. */
  end = 0;
  private readonly file: number;
  private readonly buffer = Buffer.alloc(1 << 20);
  private used = 0;

  constructor(path: string) {
    this.file = openSync(path, "w");
  }

  /** Returns where the name starts. */
  add(name: string): number {
    const bytes = Buffer.byteLength(name);
    const units = Math.ceil(bytes / NAME_UNIT);
    if (this.used + units * NAME_UNIT > this.buffer.length) this.flush();
    this.buffer.write(name, this.used);
    if (bytes % NAME_UNIT) this.buffer[this.used + bytes] = 0;
    this.used += units * NAME_UNIT;
    const start = this.end;
    this.end += units;
    return start;
  }

  close(): void {
    this.flush();
    closeSync(this.file);
  }

  private flush(): void {
    writeAll(this.file, this.buffer.subarray(0, this.used));
    this.used = 0;
  }
}

function writeAll(file: number, bytes: Uint8Array): void {
  for (let at = 0; at < bytes.length;)
    at += writeSync(file, bytes, at, bytes.length - at);
}
