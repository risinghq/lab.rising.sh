/** A place on a flat map, in metres. */
export interface Point {
  x: number;
  y: number;
}

export interface Near {
  driver: number;
  metres: number;
}

const NOBODY = -1;

export interface PositionsOptions {
  /** Driver ids go from 0 to this number, which is not one of them. */
  drivers: number;
  /** The map is a square with this side. */
  sideMetres: number;
  cellMetres: number;
  /** A position older than this is ignored. */
  oldMs: number;
  /** A driver farther away than this is of no use to anybody. */
  reachMetres: number;
}

/**
 * Where every driver is now, in the memory of one process. Each cell of the grid holds a linked
 * list of its drivers, so a move to another cell touches a few numbers and allocates nothing.
 */
export class Positions {
  private readonly columns: number;
  private readonly first: Int32Array;
  private readonly next: Int32Array;
  private readonly previous: Int32Array;
  private readonly cell: Int32Array;
  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly sentAt: Float64Array;
  private readonly free: Uint8Array;

  constructor(private readonly options: PositionsOptions) {
    const { drivers, sideMetres, cellMetres } = options;
    this.columns = Math.ceil(sideMetres / cellMetres);
    this.first = new Int32Array(this.columns ** 2).fill(NOBODY);
    this.next = new Int32Array(drivers);
    this.previous = new Int32Array(drivers);
    this.cell = new Int32Array(drivers).fill(NOBODY);
    this.x = new Float32Array(drivers);
    this.y = new Float32Array(drivers);
    this.sentAt = new Float64Array(drivers);
    this.free = new Uint8Array(drivers);
  }

  /** Replaces the position before it. `free` is what the driver's app says, and may be seconds old. */
  put(driver: number, x: number, y: number, free: boolean, now: number): void {
    const cell = this.column(y) * this.columns + this.column(x);
    if (this.cell[driver] !== cell) {
      this.leave(driver);
      this.enter(driver, cell);
    }
    this.x[driver] = x;
    this.y[driver] = y;
    this.free[driver] = free ? 1 : 0;
    this.sentAt[driver] = now;
  }

  /** The nearest free drivers, nearest first. It reads rings of cells until no other can be nearer. */
  nearest(from: Point, count: number, now: number, freeOnly = true): Near[] {
    const found: Near[] = [];
    const column = this.column(from.x);
    const row = this.column(from.y);
    const rings = Math.ceil(this.options.reachMetres / this.options.cellMetres);
    for (let ring = 0; ring <= rings; ring++) {
      if (found.length === count && found[count - 1]!.metres <= this.unread(from, column, row, ring)) break;
      this.readRing(column, row, ring, (driver) => this.consider(driver, from, count, now, freeOnly, found));
    }
    return found;
  }

  /** The nearest of the drivers in this cell and the eight around it. */
  nearestInNine(from: Point, count: number, now: number): Near[] {
    const found: Near[] = [];
    for (const ring of [0, 1])
      this.readRing(this.column(from.x), this.column(from.y), ring, (driver) =>
        this.consider(driver, from, count, now, true, found),
      );
    return found;
  }

  private consider(driver: number, from: Point, count: number, now: number, freeOnly: boolean, found: Near[]): void {
    if (freeOnly && !this.free[driver]) return;
    if (now - this.sentAt[driver]! > this.options.oldMs) return;
    const metres = Math.hypot(this.x[driver]! - from.x, this.y[driver]! - from.y);
    if (found.length === count) {
      if (metres >= found[count - 1]!.metres) return;
      found.pop();
    }
    let place = found.length;
    while (place > 0 && found[place - 1]!.metres > metres) place--;
    found.splice(place, 0, { driver, metres });
  }

  /** Nothing outside the rings before this one is nearer than this. */
  private unread({ x, y }: Point, column: number, row: number, ring: number): number {
    const { cellMetres } = this.options;
    const left = x - (column - ring + 1) * cellMetres;
    const right = (column + ring) * cellMetres - x;
    const below = y - (row - ring + 1) * cellMetres;
    const above = (row + ring) * cellMetres - y;
    return Math.min(left, right, below, above);
  }

  private readRing(column: number, row: number, ring: number, read: (driver: number) => void): void {
    for (let r = Math.max(0, row - ring); r <= Math.min(this.columns - 1, row + ring); r++) {
      const edge = Math.abs(r - row) === ring;
      const step = edge || ring === 0 ? 1 : 2 * ring;
      for (let c = column - ring; c <= column + ring; c += step) {
        if (c < 0 || c >= this.columns) continue;
        for (let driver = this.first[r * this.columns + c]!; driver !== NOBODY; driver = this.next[driver]!) read(driver);
      }
    }
  }

  private column(metres: number): number {
    return Math.min(this.columns - 1, Math.max(0, Math.floor(metres / this.options.cellMetres)));
  }

  private leave(driver: number): void {
    const cell = this.cell[driver]!;
    if (cell === NOBODY) return;
    const next = this.next[driver]!;
    const previous = this.previous[driver]!;
    if (previous === NOBODY) this.first[cell] = next;
    else this.next[previous] = next;
    if (next !== NOBODY) this.previous[next] = previous;
  }

  private enter(driver: number, cell: number): void {
    const next = this.first[cell]!;
    this.next[driver] = next;
    this.previous[driver] = NOBODY;
    if (next !== NOBODY) this.previous[next] = driver;
    this.first[cell] = driver;
    this.cell[driver] = cell;
  }
}
