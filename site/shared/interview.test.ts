import { expect, test } from "bun:test";
import { plainMove, type Turn } from "./interview.ts";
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
