import { seeded } from "@lab/bench-kit/random";
import { expect, test } from "bun:test";
import { apply, type Change } from "./change";
import { type Format, inheritFormat, moveFormat, yieldTo } from "./format";

const random = seeded(11);
const below = (limit: number) => Math.floor(random() * limit);
const CASES = 20_000;

/** One letter per character: B has the mark and - does not. */
type Marks = string;

const mark = (marks: Marks, formats: Format[]): Marks =>
  formats.reduce(
    (now, { from, to, on }) =>
      now.slice(0, from) + (on ? "B" : "-").repeat(to - from) + now.slice(to),
    marks,
  );

const edit = (marks: Marks, change: Change): Marks =>
  apply(
    marks,
    change.map((part) =>
      typeof part === "string" ? "-".repeat(part.length) : part,
    ),
  );

const marksOf = (length: number): Marks =>
  Array.from({ length }, () => (random() < 0.5 ? "B" : "-")).join("");

function formatOf(length: number): Format {
  const from = below(length);
  return {
    from,
    to: from + 1 + below(length - from),
    mark: "bold",
    on: random() < 0.5,
  };
}

function changeOf(length: number): Change {
  const parts: Change = [];
  for (let left = length; left > 0;) {
    const size = 1 + below(Math.min(3, left));
    if (random() < 0.4) parts.push("x".repeat(1 + below(2)));
    parts.push(random() < 0.6 ? size : -size);
    left -= size;
  }
  if (random() < 0.4) parts.push("x");
  return parts;
}

test("a format and an edit give the same marks in both orders", () => {
  for (let i = 0; i < CASES; i++) {
    const marks = marksOf(1 + below(9));
    const format = formatOf(marks.length);
    const change = changeOf(marks.length);
    const formatFirst = mark(
      edit(mark(marks, [format]), change),
      inheritFormat(change, format),
    );
    const editFirst = mark(edit(marks, change), moveFormat(format, change));
    expect({ marks, format, change, result: formatFirst }).toEqual({
      marks,
      format,
      change,
      result: editFirst,
    });
  }
});

test("the later of two formats wins in both orders", () => {
  for (let i = 0; i < CASES; i++) {
    const marks = marksOf(1 + below(9));
    const [earlier, later] = [formatOf(marks.length), formatOf(marks.length)];
    const inOrder = mark(marks, [earlier, later]);
    const laterFirst = mark(marks, [later, ...yieldTo(earlier, later)]);
    expect({ marks, earlier, later, result: laterFirst }).toEqual({
      marks,
      earlier,
      later,
      result: inOrder,
    });
  }
});

test("a word typed inside a range that turns bold is bold, and one at its end is not", () => {
  const bold = { from: 4, to: 14, mark: "bold", on: true };
  const [inside, atEnd]: Change[] = [
    [8, "brown "],
    [14, " again"],
  ];
  expect(moveFormat(bold, inside!)).toEqual([{ ...bold, to: 20 }]);
  expect(moveFormat(bold, atEnd!)).toEqual([bold]);
});
