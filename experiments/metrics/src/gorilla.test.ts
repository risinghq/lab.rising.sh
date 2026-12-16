import { seeded } from "@lab/bench-kit/random";
import { expect, test } from "bun:test";
import { Chunk, unpack } from "./gorilla";

const random = seeded(7);

const cases: Record<string, [number, number][]> = {
  "one point": [[1_700_000_000, 3.5]],
  "a steady reading every 10 s": Array.from({ length: 500 }, (_, i) => [i * 10, 42]),
  "whole percents at uneven gaps": Array.from({ length: 2000 }, (_, i) => [
    i * 60 + Math.floor(random() * 50),
    Math.floor(random() * 100),
  ]),
  "any doubles, gaps that jump and shrink": Array.from({ length: 2000 }, (_, i) => [
    i * 1000 + (i % 7 === 0 ? 900 : 0),
    (random() - 0.5) * 1e12,
  ]),
  "special values": [
    [0, 0],
    [1, -0],
    [2, Number.MAX_VALUE],
    [3, Number.MIN_VALUE],
    [4, Infinity],
    [5, -1e-300],
    [2 ** 31, 1],
  ],
};

for (const [name, points] of Object.entries(cases)) {
  test(`gives back every point: ${name}`, () => {
    const chunk = new Chunk();
    for (const [time, value] of points) chunk.append(time, value);
    const back: [number, number][] = [];
    unpack(chunk.finish(), (time, value) => back.push([time, value]));
    expect(back).toEqual(points);
  });
}

test("a steady reading every 10 s takes under 2 bits a point", () => {
  const chunk = new Chunk();
  for (let i = 0; i < 1000; i++) chunk.append(i * 10, 42);
  // The first point takes 96 bits and the first gap 9.
  expect(chunk.bytes * 8).toBeLessThanOrEqual(96 + 9 + 2 * 998 + 7);
});
