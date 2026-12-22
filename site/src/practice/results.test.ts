import { expect, test } from "bun:test";
import type { PracticeQuestion } from "../../shared/question.ts";
import { results } from "./results.ts";
import type { Attempt } from "./store.ts";

const step = (kind: string) => ({
  kind,
  minutes: 3,
  points: [
    { id: "a", required: true, text: "A" },
    { id: "b", required: true, text: "B" },
  ],
});
const question = {
  steps: [step("functional"), step("api")],
  conceptTitles: {},
} as unknown as PracticeQuestion;
const attempt = (...steps: object[]) => ({ steps }) as unknown as Attempt;

const skipped = { text: "", edges: "", ticked: [], checked: false, seconds: 1 };
const checked = (...ticked: string[]) => ({
  text: "x",
  edges: "",
  ticked,
  checked: true,
  seconds: 60,
});

test("a skipped step is named and does not count as missed", () => {
  const { verdict, detail, steps } = results(question, attempt(skipped, checked("a", "b")));
  expect(verdict).toBe("Every required point met in the steps you checked.");
  expect(detail).toContain("1 of 2 steps");
  expect(detail).toContain("2 of 2 required");
  expect(steps.map((each) => each.note)).toEqual(["Skipped", "1:00 of 3:00"]);
});

test("a run with no checked step has no score", () => {
  expect(results(question, attempt(skipped, skipped)).verdict).toBe("No step checked.");
});
