import { Book, fillsFor, NONE } from "./book";
import * as itch from "./itch";
import { ADD, ALL, CANCEL, TAKE, type Stream } from "./stream";

const SECONDS_IN_A_DAY = 86_400;

export interface StockCount {
  locate: number;
  symbol: string;
  /** Messages that change the book: adds, trades, cancels and replaces. */
  messages: number;
  /** Ids the stream will hand out: one per add and one per replace. */
  ids: number;
}

/** Counts each stock's messages, so the busiest can be chosen and their books sized. */
export async function countStocks(path: string): Promise<StockCount[]> {
  const stocks = new Map<number, StockCount>();
  const of = (locate: number) => {
    let stock = stocks.get(locate);
    if (!stock) stocks.set(locate, (stock = { locate, symbol: "", messages: 0, ids: 0 }));
    return stock;
  };
  await itch.readItch(path, (data, at) => {
    const type = data[at]!;
    // R, then A F U, then E C X D.
    if (type === 82) of(itch.locate(data, at)).symbol = itch.symbol(data, at);
    else if (type === 65 || type === 70 || type === 85) {
      const stock = of(itch.locate(data, at));
      stock.messages++;
      stock.ids++;
    } else if (type === 69 || type === 67 || type === 88 || type === 68) of(itch.locate(data, at)).messages++;
  });
  return [...stocks.values()].sort((a, b) => b.messages - a.messages);
}

/** How well a book with price-time priority repeats the exchange's own trades. */
export interface Check {
  /** Runs of trades against one side at one moment, each read as one incoming order. */
  takes: number;
  /** Takes where our book picked the same resting orders and shares, in the same sequence. */
  same: number;
  /** Shares traded at a price of their own, as in the opening and closing auctions. */
  auctionShares: number;
  tradedShares: number;
}

export interface Extracted {
  stream: Stream;
  check: Check;
  /** How many times the best bid or offer, price or size, changed in each second of the day. */
  topChanges: Int32Array;
}

/** A column that grows as the file is read. */
class Column<Array extends Int32Array | Float64Array> {
  count = 0;
  constructor(public values: Array) {}

  push(value: number): void {
    if (this.count === this.values.length) {
      const grown = new (this.values.constructor as new (length: number) => Array)(this.values.length * 2);
      grown.set(this.values);
      this.values = grown;
    }
    this.values[this.count++] = value;
  }
}

/** One stock being turned into a stream while the file is read. */
class Extraction {
  private readonly kind = new Column(new Int32Array(1 << 16));
  private readonly id = new Column(new Int32Array(1 << 16));
  private readonly buys = new Column(new Int32Array(1 << 16));
  private readonly price = new Column(new Int32Array(1 << 16));
  private readonly shares = new Column(new Int32Array(1 << 16));
  private readonly time = new Column(new Float64Array(1 << 16));
  private readonly ids = new Map<number, number>();
  /** The side and price of every id, kept here because the book forgets an order once it is gone. */
  private readonly sides: boolean[] = [];
  private readonly prices: number[] = [];
  private readonly book: Book;
  private readonly deletedAt: Float64Array;
  private readonly topChanges = new Int32Array(SECONDS_IN_A_DAY);
  private readonly check: Check = { takes: 0, same: 0, auctionShares: 0, tradedShares: 0 };
  private readonly fills;
  private readonly peeked;
  /** Trades not yet read as one take: the resting orders and their shares. */
  private group: { time: number; restingBuys: boolean; orders: number[]; shares: number[] } | undefined;
  private top = [NONE, 0, NONE, 0];

  constructor(private readonly stock: StockCount) {
    this.book = Book.create(stock.ids);
    this.deletedAt = new Float64Array(stock.ids).fill(NaN);
    this.fills = fillsFor(stock.ids);
    this.peeked = fillsFor(stock.ids);
  }

  read(data: Buffer, at: number): void {
    const type = data[at]!;
    const time = itch.time(data, at);
    if (type === 69) return this.trade(time, itch.executed(data, at));
    this.endGroup();
    if (type === 65 || type === 70) {
      const order = itch.added(data, at);
      this.add(time, order.reference, order.buys, order.price, order.shares);
    } else if (type === 85) {
      const order = itch.replaced(data, at);
      const old = this.ids.get(order.old);
      if (old === undefined) throw new Error(`replace of an unknown order ${order.old}`);
      this.event(CANCEL, old, 0, 0, ALL, time);
      this.add(time, order.reference, this.sides[old]!, order.price, order.shares);
    } else if (type === 67) {
      const trade = itch.executed(data, at);
      this.check.auctionShares += trade.shares;
      this.check.tradedShares += trade.shares;
      this.event(CANCEL, this.idOf(trade.reference), 0, 0, trade.shares, time);
    } else if (type === 88) {
      const cancel = itch.cancelled(data, at);
      this.event(CANCEL, this.idOf(cancel.reference), 0, 0, cancel.shares, time);
    } else if (type === 68) {
      const id = this.idOf(itch.deleted(data, at));
      this.deletedAt[id] = time;
      this.event(CANCEL, id, 0, 0, ALL, time);
    }
  }

  finish(): Extracted {
    this.endGroup();
    const stream: Stream = {
      symbol: this.stock.symbol,
      count: this.kind.count,
      kind: this.kind.values,
      id: this.id.values,
      buys: this.buys.values,
      price: this.price.values,
      shares: this.shares.values,
      time: this.time.values,
      ids: this.stock.ids,
      deletedAt: this.deletedAt,
    };
    return { stream, check: this.check, topChanges: this.topChanges };
  }

  private add(time: number, reference: number, buys: boolean, price: number, shares: number): void {
    const id = this.ids.size;
    this.ids.set(reference, id);
    this.sides[id] = buys;
    this.event(ADD, id, buys ? 1 : 0, price, shares, time);
  }

  private idOf(reference: number): number {
    const id = this.ids.get(reference);
    if (id === undefined) throw new Error(`a message for an unknown order ${reference}`);
    return id;
  }

  /** Trades at one moment against one side came from one incoming order. */
  private trade(time: number, { reference, shares }: { reference: number; shares: number }): void {
    const id = this.idOf(reference);
    const restingBuys = this.sides[id]!;
    if (this.group && (this.group.time !== time || this.group.restingBuys !== restingBuys)) this.endGroup();
    this.group ??= { time, restingBuys, orders: [], shares: [] };
    const last = this.group.orders.length - 1;
    if (this.group.orders[last] === id) this.group.shares[last]! += shares;
    else {
      this.group.orders.push(id);
      this.group.shares.push(shares);
    }
    this.check.tradedShares += shares;
  }

  /** Asks our book which orders the take would trade with, then applies the exchange's trades. */
  private endGroup(): void {
    const group = this.group;
    if (!group) return;
    this.group = undefined;
    const buys = !group.restingBuys;
    let limit = buys ? 0 : ALL;
    let total = 0;
    for (const [n, id] of group.orders.entries()) {
      limit = buys ? Math.max(limit, this.prices[id]!) : Math.min(limit, this.prices[id]!);
      total += group.shares[n]!;
    }
    this.book.peek(buys, limit, total, this.peeked);
    this.check.takes++;
    if (this.sameAs(group)) this.check.same++;
    this.kind.push(TAKE);
    this.id.push(NONE);
    this.buys.push(buys ? 1 : 0);
    this.price.push(limit);
    this.shares.push(total);
    this.time.push(group.time);
    for (const [n, id] of group.orders.entries()) this.book.cancel(id, group.shares[n]!);
    this.noteTop(group.time);
  }

  private sameAs(group: { orders: number[]; shares: number[] }): boolean {
    if (this.peeked.count !== group.orders.length) return false;
    for (let n = 0; n < group.orders.length; n++) {
      if (this.peeked.order[n] !== group.orders[n] || this.peeked.shares[n] !== group.shares[n]) return false;
    }
    return true;
  }

  private event(kind: number, id: number, buys: number, price: number, shares: number, time: number): void {
    this.kind.push(kind);
    this.id.push(id);
    this.buys.push(buys);
    this.price.push(price);
    this.shares.push(shares);
    this.time.push(time);
    if (kind === ADD) {
      this.prices[id] = price;
      this.book.submit(id, buys === 1, price, shares, true, this.fills);
    } else this.book.cancel(id, shares);
    this.noteTop(time);
  }

  private noteTop(time: number): void {
    const book = this.book;
    const now = [book.bestPrice(true), book.bestShares(true), book.bestPrice(false), book.bestShares(false)];
    if (now.some((value, n) => value !== this.top[n])) {
      this.topChanges[Math.floor(time / 1e9)]!++;
      this.top = now;
    }
  }
}

/** Reads the file once and turns the chosen stocks into streams, checking our book against each trade. */
export async function extract(path: string, stocks: StockCount[]): Promise<Extracted[]> {
  const byLocate = new Map(stocks.map((stock) => [stock.locate, new Extraction(stock)]));
  await itch.readItch(path, (data, at) => {
    const type = data[at]!;
    if (type !== 65 && type !== 70 && type !== 85 && type !== 69 && type !== 67 && type !== 88 && type !== 68) return;
    byLocate.get(itch.locate(data, at))?.read(data, at);
  });
  return [...byLocate.values()].map((extraction) => extraction.finish());
}
