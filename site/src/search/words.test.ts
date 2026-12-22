import { expect, test } from "bun:test";
import { isMatch, searchWords } from "./words.ts";

test("a question is searched by the words that say what it is about", () => {
  expect(searchWords("How do I pick a shard key?")).toEqual(["shard", "key?"]);
  expect(searchWords("what is this")).toEqual(["what", "is", "this"]);
});

test("other forms of a word match and a shared first letter does not", () => {
  expect(isMatch("idempotency", "Idempotent")).toBe(true);
  expect(isMatch("apis", "API")).toBe(true);
  expect(isMatch("cache", "caching")).toBe(true);
  expect(isMatch("qwxyz", "Q")).toBe(false);
  expect(isMatch("zipf", "zip")).toBe(false);
});
