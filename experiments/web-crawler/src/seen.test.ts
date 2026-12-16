import { expect, test } from "bun:test";
import { BloomFilter, FingerprintSet } from "./seen";
import { links } from "./links";

const urls = (from: number, count: number) =>
  Array.from(
    { length: count },
    (_, i) => `https://site${(from + i) % 997}.example/page/${from + i}`,
  );

test("the Bloom filter never calls a seen address new, and is wrong near the planned rate", () => {
  const filter = new BloomFilter(100_000, 10);
  for (const url of urls(0, 100_000)) filter.addNew(url);
  // A filter with false "new" answers would fail here.
  for (const url of urls(0, 100_000)) expect(filter.addNew(url)).toBe(false);
  const wrong = urls(100_000, 100_000).filter((url) => filter.has(url)).length;
  // 10 bits a key and 7 probes give about 0.8% in theory.
  expect(wrong / 100_000).toBeGreaterThan(0.005);
  expect(wrong / 100_000).toBeLessThan(0.012);
  expect(filter.bytes).toBe(125_000);
});

test("the fingerprint set answers exactly at this size", () => {
  const set = new FingerprintSet(100_000);
  for (const url of urls(0, 100_000)) expect(set.addNew(url)).toBe(true);
  for (const url of urls(0, 200_000)) set.addNew(url);
  expect(set.count).toBe(200_000);
  expect(set.addPrint(0, 0)).toBe(true);
  expect(set.addPrint(0, 1)).toBe(false);
});

test("links are absolute, without fragments, once each, and follow <base>", async () => {
  const html = `<html><head><base href="https://cdn.example/docs/"></head><body>
    <a href="intro">a</a><a href="intro#part">b</a><a href="mailto:x@y">c</a>
    <a href="//other.example/x">d</a><a href=" /top ">e</a><a>f</a></body></html>`;
  expect(await links(html, "https://www.example/page")).toEqual([
    "https://cdn.example/docs/intro",
    "https://other.example/x",
    "https://cdn.example/top",
  ]);
});
