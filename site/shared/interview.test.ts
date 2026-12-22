import { expect, test } from "bun:test";
import { marksOf, plainMove, type Turn } from "./interview.ts";
import type { Step } from "./steps.ts";

const point = (id: string, required = true) => ({
  id,
  required,
  text: `${id} text`,
  ask: `${id}?`,
  answer: "",
});
const step: Step = {
  kind: "design",
  minutes: 5,
  prompt: "",
  points: [point("first"), point("extra", false), point("second")],
};
const turn = (name: string, level: Turn["level"], reply = "words"): Turn => ({
  point: name,
  level,
  say: "",
  reply,
});

const CASES: [string, string[], Turn[], string | undefined][] = [
  ["starts with the first required point", [], [], "first question"],
  ["skips a met point and an optional one", ["first"], [], "second question"],
  ["gives a hint after one miss", [], [turn("first", "question")], "first hint"],
  [
    "closes a point after the hint",
    [],
    [turn("first", "question"), turn("first", "hint")],
    "second question",
  ],
  ["closes a point that the reader passes", [], [turn("first", "question", "")], "second question"],
  ["ends when every required point is settled", ["first", "second"], [], undefined],
];

test.each(CASES)("the interview %s", (_, met, turns, expected) => {
  const move = plainMove(step, met, turns);
  expect(move && `${move.point} ${move.level}`).toBe(expected);
});

test("each required point has one mark, and a point given up is missed even when touched", () => {
  const touched = (id: string) => ({ id, quote: "words", lacks: "the rest" });
  const points = [...step.points, point("third"), point("fourth")];
  const marks = marksOf(
    { ...step, points },
    {
      met: [
        { id: "first", quote: "words" },
        { id: "extra", quote: "words" },
      ],
      touched: [touched("second"), touched("third")],
      turns: [turn("second", "question", "")],
      corrections: [],
    },
  );
  expect(marks).toEqual({ total: 4, covered: 1, short: [touched("third")], unsaid: 1, missed: 1 });
});
