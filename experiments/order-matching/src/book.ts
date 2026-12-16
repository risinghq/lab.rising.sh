/**
 * One stock's order book with price-time priority: the best price trades
 * first, and among equal prices the order that came first.
 *
 * Everything lives in one SharedArrayBuffer of typed arrays, so threads can
 * share a book. An order's id is its slot, so ids run from 0 to `orders - 1`.
 * A price level holds its orders as a linked line, oldest at the head. Each
 * side keeps its levels sorted from worst to best, so the best is the last one
 * and trading it away is a pop.
 */
export const NONE = -1;

const HEADER = 4;
const BIDS = 0;
const ASKS = 1;
const FREE = 2;
/** The word that threads sharing the book lock on. The book itself never touches it. */
export const LOCK = 3;

export interface Fills {
  count: number;
  /** The resting order that traded. */
  order: Int32Array;
  shares: Int32Array;
  price: Int32Array;
}

export const fillsFor = (size: number): Fills => ({
  count: 0,
  order: new Int32Array(size),
  shares: new Int32Array(size),
  price: new Int32Array(size),
});

export class Book {
  readonly header: Int32Array;
  private readonly price: Int32Array;
  private readonly shares: Int32Array;
  private readonly buys: Int32Array;
  private readonly next: Int32Array;
  private readonly prev: Int32Array;
  private readonly level: Int32Array;
  private readonly levelPrice: Int32Array;
  private readonly head: Int32Array;
  private readonly tail: Int32Array;
  private readonly levelShares: Int32Array;
  private readonly free: Int32Array;
  /** Index 0 holds the bid levels and index 1 the ask levels, each sorted from worst to best. */
  private readonly sides: [Int32Array, Int32Array];

  private constructor(
    readonly memory: SharedArrayBuffer,
    readonly orders: number,
    readonly levels: number,
  ) {
    let at = 0;
    const take = (count: number) => {
      const view = new Int32Array(memory, at * 4, count);
      at += count;
      return view;
    };
    this.header = take(HEADER);
    this.price = take(orders);
    this.shares = take(orders);
    this.buys = take(orders);
    this.next = take(orders);
    this.prev = take(orders);
    this.level = take(orders);
    this.levelPrice = take(levels);
    this.head = take(levels);
    this.tail = take(levels);
    this.levelShares = take(levels);
    this.free = take(levels);
    this.sides = [take(levels), take(levels)];
  }

  static create(orders: number, levels = Math.min(orders, 1 << 20)): Book {
    const memory = new SharedArrayBuffer((HEADER + orders * 6 + levels * 7) * 4);
    const book = new Book(memory, orders, levels);
    for (let slot = 0; slot < levels; slot++) book.free[slot] = levels - 1 - slot;
    book.header[FREE] = levels;
    return book;
  }

  /** The same book, seen from another thread. */
  static attach(memory: SharedArrayBuffer, orders: number, levels: number): Book {
    return new Book(memory, orders, levels);
  }

  /** Shares still resting for an order, 0 once it is gone or never came. */
  sharesOf(id: number): number {
    return this.shares[id]!;
  }

  bestPrice(buys: boolean): number {
    const side = buys ? BIDS : ASKS;
    const count = this.header[side]!;
    return count ? this.levelPrice[this.sides[side][count - 1]!]! : NONE;
  }

  bestShares(buys: boolean): number {
    const side = buys ? BIDS : ASKS;
    const count = this.header[side]!;
    return count ? this.levelShares[this.sides[side][count - 1]!]! : 0;
  }

  /**
   * Matches an order against the other side for as long as its price allows,
   * writes the trades into `fills`, and rests what is left unless `rest` is
   * false. Returns the shares left.
   */
  submit(id: number, buys: boolean, price: number, shares: number, rest: boolean, fills: Fills): number {
    fills.count = 0;
    const other = buys ? ASKS : BIDS;
    const sorted = this.sides[other];
    while (shares > 0 && this.header[other]! > 0) {
      const slot = sorted[this.header[other]! - 1]!;
      const best = this.levelPrice[slot]!;
      if (buys ? best > price : best < price) break;
      while (shares > 0 && this.head[slot] !== NONE) {
        const resting = this.head[slot]!;
        const traded = Math.min(shares, this.shares[resting]!);
        const n = fills.count++;
        fills.order[n] = resting;
        fills.shares[n] = traded;
        fills.price[n] = best;
        shares -= traded;
        this.reduce(resting, traded);
      }
    }
    if (rest && shares > 0) this.place(id, buys, price, shares);
    return shares;
  }

  /** The trades `submit` would make with `rest` false, without changing the book. */
  peek(buys: boolean, price: number, shares: number, fills: Fills): void {
    fills.count = 0;
    const other = buys ? ASKS : BIDS;
    const sorted = this.sides[other];
    for (let index = this.header[other]! - 1; index >= 0 && shares > 0; index--) {
      const slot = sorted[index]!;
      const best = this.levelPrice[slot]!;
      if (buys ? best > price : best < price) break;
      for (let resting = this.head[slot]!; resting !== NONE && shares > 0; resting = this.next[resting]!) {
        const traded = Math.min(shares, this.shares[resting]!);
        const n = fills.count++;
        fills.order[n] = resting;
        fills.shares[n] = traded;
        fills.price[n] = best;
        shares -= traded;
      }
    }
  }

  /** Takes shares off a resting order, and the order off the book once none are left. */
  cancel(id: number, shares: number): void {
    if (this.shares[id]! > 0) this.reduce(id, Math.min(shares, this.shares[id]!));
  }

  private reduce(id: number, shares: number): void {
    const slot = this.level[id]!;
    this.shares[id]! -= shares;
    this.levelShares[slot]! -= shares;
    if (this.shares[id]! > 0) return;
    const before = this.prev[id]!;
    const after = this.next[id]!;
    if (before === NONE) this.head[slot] = after;
    else this.next[before] = after;
    if (after === NONE) this.tail[slot] = before;
    else this.prev[after] = before;
    if (this.head[slot] === NONE) this.removeLevel(this.buys[id]! === 1, slot);
  }

  private place(id: number, buys: boolean, price: number, shares: number): void {
    const side = buys ? BIDS : ASKS;
    const sorted = this.sides[side];
    const count = this.header[side]!;
    const index = this.search(side, price);
    let slot: number;
    if (index < count && this.levelPrice[sorted[index]!] === price) {
      slot = sorted[index]!;
    } else {
      if (this.header[FREE] === 0) throw new Error(`more than ${this.levels} price levels`);
      slot = this.free[--this.header[FREE]!]!;
      this.levelPrice[slot] = price;
      this.head[slot] = NONE;
      this.tail[slot] = NONE;
      this.levelShares[slot] = 0;
      sorted.copyWithin(index + 1, index, count);
      sorted[index] = slot;
      this.header[side] = count + 1;
    }
    this.price[id] = price;
    this.shares[id] = shares;
    this.buys[id] = buys ? 1 : 0;
    this.level[id] = slot;
    this.next[id] = NONE;
    this.prev[id] = this.tail[slot]!;
    if (this.tail[slot] === NONE) this.head[slot] = id;
    else this.next[this.tail[slot]!] = id;
    this.tail[slot] = id;
    this.levelShares[slot]! += shares;
  }

  private removeLevel(buys: boolean, slot: number): void {
    const side = buys ? BIDS : ASKS;
    const sorted = this.sides[side];
    const count = this.header[side]!;
    const index = sorted[count - 1] === slot ? count - 1 : this.search(side, this.levelPrice[slot]!);
    sorted.copyWithin(index, index + 1, count);
    this.header[side] = count - 1;
    this.free[this.header[FREE]!++] = slot;
  }

  /** Where a price sits in a side's levels, sorted from worst to best: the first level not worse than it. */
  private search(side: number, price: number): number {
    const sorted = this.sides[side];
    const key = side === BIDS ? price : -price;
    let low = 0;
    let high = this.header[side]!;
    while (low < high) {
      const middle = (low + high) >>> 1;
      const at = this.levelPrice[sorted[middle]!]!;
      if ((side === BIDS ? at : -at) < key) low = middle + 1;
      else high = middle;
    }
    return low;
  }
}
