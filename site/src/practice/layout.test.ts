import { describe, expect, test } from "bun:test";
import { arrange, route, settle, type Arrow, type Box, type Size } from "./layout.ts";

const node: Size = { width: 120, height: 44 };
const label: Size = { width: 80, height: 22 };
const room: Size = { width: 900, height: 500 };
const sizes = (...keys: string[]) => new Map(keys.map((key) => [key, node]));
const arrow = (from: string, to: string): Arrow => ({ from, to, label });

const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const boxed = (point: { x: number; y: number }): Box => ({ ...point, ...node });
const middled = ({ x, y }: { x: number; y: number }): Box => ({
  x: x - label.width / 2,
  y: y - label.height / 2,
  ...label,
});

describe("arrange", () => {
  test("a chain reads in the direction of its arrows", () => {
    const chain = [arrow("a", "b"), arrow("b", "c")];
    const wide = arrange(sizes("c", "b", "a"), chain, "right", room);
    expect(wide.a!.x).toBeLessThan(wide.b!.x);
    expect(wide.b!.x).toBeLessThan(wide.c!.x);
    const narrow = arrange(sizes("c", "b", "a"), chain, "down", { width: 340, height: 400 });
    expect(narrow.a!.y).toBeLessThan(narrow.b!.y);
    expect(narrow.b!.y).toBeLessThan(narrow.c!.y);
  });
});

describe("settle", () => {
  test("keeps the reader's places and puts new components on free room", () => {
    const kept = { a: { x: 40, y: 60 }, b: { x: 300, y: 60 } };
    const arrows = [arrow("a", "b"), arrow("a", "c"), arrow("b", "d")];
    const places = settle(kept, sizes("a", "b", "c", "d", "e"), arrows, "right", room);
    expect(places).toMatchObject(kept);
    const boxes = Object.values(places).map(boxed);
    expect(boxes).toHaveLength(5);
    boxes.forEach((box, i) => {
      for (const other of boxes.slice(i + 1)) expect(overlap(box, other)).toBe(false);
    });
  });
});

describe("route", () => {
  const boxes = new Map([
    ["a", boxed({ x: 0, y: 200 })],
    ["b", boxed({ x: 300, y: 200 })],
    ["c", boxed({ x: 600, y: 200 })],
  ]);

  test("an arrow goes round a component in its way", () => {
    const [far] = route(boxes, [arrow("a", "c")]);
    expect(overlap(middled(far!.label), boxes.get("b")!)).toBe(false);
  });

  test("arrows between the same two components do not share a line or a label", () => {
    const routes = route(boxes, [arrow("a", "b"), arrow("b", "a"), arrow("a", "b")]);
    expect(new Set(routes.map((r) => r.path)).size).toBe(3);
    const [first, second, third] = routes.map((r) => middled(r.label));
    expect(overlap(first!, second!)).toBe(false);
    expect(overlap(first!, third!)).toBe(false);
    expect(overlap(second!, third!)).toBe(false);
  });

  test("an arrow from a component to itself stays off the other arrows", () => {
    for (const direction of ["right", "down"] as const) {
      const arrows = [arrow("a", "a"), arrow("a", "b"), arrow("a", "c")];
      const places = arrange(sizes("a", "b", "c"), arrows, direction, room);
      const drawn = new Map(Object.entries(places).map(([key, at]) => [key, boxed(at)]));
      const words = route(drawn, arrows).map((r) => middled(r.label));
      const taken = [...drawn.values(), words[1]!, words[2]!];
      expect(taken.filter((box) => overlap(words[0]!, box))).toEqual([]);
    }
  });

  test("two labels side by side on a phone stay apart and on the canvas", () => {
    const words: Size[] = [
      { width: 130, height: 20 },
      { width: 130, height: 20 },
      { width: 172, height: 38 },
    ];
    const widths = { a: 93, b: 118, c: 91, d: 97 };
    const parts = new Map(
      Object.entries(widths).map(([key, width]) => [key, { width, height: 46 }]),
    );
    const arrows = [arrow("a", "b"), arrow("b", "c"), arrow("b", "d")].map((drawn, i) => ({
      ...drawn,
      label: words[i]!,
    }));
    const places = arrange(parts, arrows, "down", { width: 366, height: 0 });
    const drawn = new Map([...parts].map(([key, size]) => [key, { ...places[key]!, ...size }]));
    const labels = route(drawn, arrows).map(({ label: { x, y } }, i) => {
      const { width, height } = words[i]!;
      return { x: x - width / 2, y: y - height / 2, width, height };
    });
    for (const { x, y } of labels) expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
    const taken = [...drawn.values(), ...labels];
    taken.forEach((box, i) => {
      for (const other of taken.slice(i + 1)) expect(overlap(box, other)).toBe(false);
    });
  });

  test("an arrow back past the others stays on the canvas, even in a crowd", () => {
    const crowd = new Map<string, Box>([
      ["reader", { x: 142, y: 24, width: 83, height: 44 }],
      ["service", { x: 111, y: 149, width: 144, height: 44 }],
      ["cache", { x: 217, y: 274, width: 72, height: 44 }],
      ["store", { x: 206, y: 328, width: 95, height: 44 }],
      ["queue", { x: 24, y: 382, width: 79, height: 44 }],
    ]);
    const words = { width: 120, height: 37 };
    const arrows = [
      arrow("reader", "service"),
      arrow("service", "cache"),
      arrow("service", "store"),
      arrow("store", "reader"),
      arrow("store", "reader"),
    ].map((drawn) => ({ ...drawn, label: words }));
    for (const { label: at } of route(crowd, arrows)) {
      expect(at.x).toBeGreaterThanOrEqual(words.width / 2);
      expect(at.y).toBeGreaterThanOrEqual(words.height / 2);
    }
  });

  test("an arrow starts and ends at the edges of its components", () => {
    const [near] = route(boxes, [arrow("a", "b")]);
    const numbers = near!.path.match(/-?[\d.]+/g)!.map(Number);
    expect(numbers[0]).toBeCloseTo(120, -1);
    expect(numbers.at(-2)).toBeCloseTo(300, -1);
  });
});
