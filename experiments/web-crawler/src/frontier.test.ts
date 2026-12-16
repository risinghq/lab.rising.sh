import { expect, test } from "bun:test";
import { Frontier } from "./frontier";

const limits = { pauseMs: 1000, pagesPerSite: 3, depth: 2 };

test("a site gets one page at a time, and its next page only after the pause", () => {
  const frontier = new Frontier(limits);
  for (const path of ["a", "b", "c"])
    frontier.add(`https://shop.example/${path}`, "shop.example", 0);
  frontier.add("https://news.example/", "news.example", 0);

  const first = frontier.take(0);
  const second = frontier.take(0);
  expect(
    [first, second].map((page) => typeof page === "object" && page.site).sort(),
  ).toEqual(["news.example", "shop.example"]);
  // The shop's page is still in progress, and the news site has nothing left.
  expect(frontier.take(0)).toBe(Infinity);

  frontier.done("shop.example", 500);
  expect(frontier.take(900)).toBe(600);
  expect(frontier.take(1500)).toMatchObject({ url: "https://shop.example/b" });
});

test("a site stops at its share of pages, and a page past the depth is refused", () => {
  const frontier = new Frontier(limits);
  const added = Array.from({ length: 5 }, (_, month) =>
    frontier.add(`https://calendar.example/${month}`, "calendar.example", 0),
  );
  expect(added).toEqual([true, true, true, false, false]);
  expect(frontier.add("https://deep.example/", "deep.example", 3)).toBe(false);
  expect(frontier.rejected).toEqual({ deep: 1, full: 2 });
  expect(frontier.size).toBe(3);
});

test("the site that may be asked soonest comes first", () => {
  const frontier = new Frontier(limits);
  const sites = ["a", "b", "c", "d"];
  for (const site of sites) {
    frontier.add(`https://${site}/1`, site, 0);
    frontier.add(`https://${site}/2`, site, 0);
  }
  for (const _ of sites) frontier.take(0);
  // They end in this order, so they may be asked again in the same order.
  for (const [i, site] of ["c", "a", "d", "b"].entries())
    frontier.done(site, i * 10);
  const order: string[] = [];
  for (
    let next = frontier.take(5000);
    typeof next === "object";
    next = frontier.take(5000)
  )
    order.push(next.site);
  expect(order).toEqual(["c", "a", "d", "b"]);
});
