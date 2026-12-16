import { expect, test } from "bun:test";
import { seeded } from "@lab/bench-kit/random";
import { keyGaps, requestsSent } from "./typing";

test("a request goes out after each pause longer than the wait, and after the last key", () => {
  const cases: [string, number[], number, number][] = [
    ["one letter", [], 100, 1],
    ["fast typist", [80, 90, 70], 100, 1],
    ["every pause long", [150, 200, 300], 100, 4],
    ["a pause equal to the wait sends nothing", [100, 50], 100, 1],
    ["no wait asks for every letter", [80, 90, 70], 0, 4],
  ];
  for (const [name, gaps, wait, want] of cases) expect([name, requestsSent(gaps, wait)]).toEqual([name, want]);
});

test("key gaps average the mean asked for", () => {
  const gaps = keyGaps(seeded(1), 200_001, 240);
  expect(gaps.length).toBe(200_000);
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  expect(Math.abs(mean - 240)).toBeLessThan(2);
});
