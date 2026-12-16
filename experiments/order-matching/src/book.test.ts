import { expect, test } from "bun:test";
import { seeded } from "@lab/bench-kit/random";
import { Book, fillsFor } from "./book";

test("the best price trades first, and among equal prices the older order", () => {
  const book = Book.create(4);
  const fills = fillsFor(4);
  const [ana, carla, ben, seller] = [0, 1, 2, 3];
  book.submit(ana, true, 100200, 100, true, fills);
  book.submit(carla, true, 100500, 100, true, fills);
  book.submit(ben, true, 100500, 100, true, fills);
  book.submit(seller, false, 0, 100, false, fills);
  expect(fills.count).toBe(1);
  expect(fills.order[0]).toBe(carla);
  expect(fills.price[0]).toBe(100500);
});

/** A book anyone can check by reading it: every order in a list, sorted when asked. */
class Plain {
  private resting: { id: number; buys: boolean; price: number; shares: number; came: number }[] = [];
  private came = 0;

  submit(id: number, buys: boolean, price: number, shares: number, rest: boolean): number[][] {
    const fills: number[][] = [];
    const other = this.resting
      .filter((order) => order.buys !== buys && (buys ? order.price <= price : order.price >= price))
      .sort((a, b) => (buys ? a.price - b.price : b.price - a.price) || a.came - b.came);
    for (const order of other) {
      if (shares === 0) break;
      const traded = Math.min(shares, order.shares);
      fills.push([order.id, traded, order.price]);
      order.shares -= traded;
      shares -= traded;
    }
    if (rest && shares > 0) this.resting.push({ id, buys, price, shares, came: this.came++ });
    this.resting = this.resting.filter((order) => order.shares > 0);
    return fills;
  }

  cancel(id: number, shares: number): void {
    const order = this.resting.find((order) => order.id === id);
    if (order) order.shares -= Math.min(shares, order.shares);
    this.resting = this.resting.filter((order) => order.shares > 0);
  }

  best(buys: boolean): number {
    const prices = this.resting.filter((order) => order.buys === buys).map((order) => order.price);
    return prices.length ? (buys ? Math.max(...prices) : Math.min(...prices)) : -1;
  }
}

test("trades the same as a plain sorted list over 20,000 random orders", () => {
  const orders = 20_000;
  const book = Book.create(orders, 64);
  const plain = new Plain();
  const fills = fillsFor(orders);
  const peeked = fillsFor(orders);
  const next = seeded(7);
  const random = (below: number) => Math.floor(next() * below);
  for (let id = 0; id < orders; id++) {
    if (id > 10 && random(4) === 0) {
      const target = random(id);
      const shares = 1 + random(300);
      book.cancel(target, shares);
      plain.cancel(target, shares);
      continue;
    }
    const buys = random(2) === 0;
    const price = 1000 + random(40) * 10;
    const shares = 1 + random(500);
    const rest = random(5) !== 0;
    if (!rest) book.peek(buys, price, shares, peeked);
    book.submit(id, buys, price, shares, rest, fills);
    const got = Array.from({ length: fills.count }, (_, n) => [fills.order[n]!, fills.shares[n]!, fills.price[n]!]);
    expect(got).toEqual(plain.submit(id, buys, price, shares, rest));
    if (!rest) expect(peeked.order.subarray(0, peeked.count)).toEqual(fills.order.subarray(0, fills.count));
    expect(book.bestPrice(true)).toBe(plain.best(true));
    expect(book.bestPrice(false)).toBe(plain.best(false));
  }
});
