import { expect, test } from "bun:test";
import { CODE_SPACE, encode } from "./base62";
import { shuffler } from "./shuffle";

test("consecutive numbers give distinct seven-character codes out of order", () => {
  const shuffle = shuffler("key");
  const codes = Array.from({ length: 20_000 }, (_, n) => encode(shuffle(BigInt(n))));
  expect(new Set(codes).size).toBe(codes.length);
  expect(codes.every((code) => /^[0-9A-Za-z]{7}$/.test(code))).toBe(true);
  expect(codes.slice(0, 100)).not.toEqual(codes.slice(0, 100).sort());
});

test("the largest number stays inside the code space", () => {
  const value = shuffler("key")(CODE_SPACE - 1n);
  expect(value >= 0n && value < CODE_SPACE).toBe(true);
});
