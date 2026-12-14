import { expect, test } from "bun:test";
import { typedChange } from "./typed-change.ts";

const cases = [
  { name: "a letter at the end", before: "flood", after: "floods", caret: 6, change: [5, "s"] },
  { name: "the first of two equal letters", before: "lod", after: "llod", caret: 1, change: ["l"] },
  { name: "the second of them", before: "lod", after: "llod", caret: 2, change: [1, "l"] },
  { name: "a deleted middle", before: "a big cat", after: "a cat", caret: 2, change: [2, -4] },
  {
    name: "a replaced word",
    before: "a big cat",
    after: "a red cat",
    caret: 5,
    change: [2, -3, "red"],
  },
  { name: "everything deleted", before: "ab", after: "", caret: 0, change: [-2] },
  {
    name: "an emoji that shares its first half",
    before: "😀",
    after: "😁",
    caret: 2,
    change: [-2, "😁"],
  },
  {
    name: "an emoji that shares its second half",
    before: "😀",
    after: "🈀",
    caret: 0,
    change: [-2, "🈀"],
  },
  { name: "an emoji before another", before: "😀", after: "😁😀", caret: 2, change: ["😁"] },
  { name: "nothing", before: "ab", after: "ab", caret: 1, change: [1] },
];

for (const { name, before, after, caret, change } of cases)
  test(`typed: ${name}`, () => {
    expect(typedChange(before, after, caret)).toEqual(change);
  });
