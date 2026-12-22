import { expect, test } from "bun:test";
import type { InterviewRequest } from "../../shared/interview.ts";
import type { Step } from "../../shared/steps.ts";
import { readJudgement } from "./judge.ts";

const point = (id: string) => ({ id, required: true, text: id, ask: `${id}?`, answer: "" });
const step: Step = { kind: "design", minutes: 5, points: [point("cache"), point("index")] };
const request: InterviewRequest = {
  question: "q",
  step: 0,
  answer: "I keep hot links in Redis, for one hour.",
  edges: "",
  earlier: "",
  met: [],
  turns: [],
};

function read(
  quote: string,
  stop_reason = "end_turn",
  state = "met",
  lacks = "",
  answer = request.answer,
) {
  const judgement = {
    points: [{ id: "cache", quote, state, lacks }],
    correction: "",
    asks_about: "index",
    say: "How do you find a link?",
  };
  return readJudgement(
    step,
    { ...request, answer },
    {
      stop_reason,
      content: [{ type: "text", text: JSON.stringify(judgement) }],
      usage: { input_tokens: 0, output_tokens: 0 },
    },
  );
}

test("a point is met by the reader's own words, whatever their case and punctuation", () => {
  expect(read("hot links in redis for one hour")).toEqual({
    met: [{ id: "cache", quote: "hot links in redis for one hour" }],
    touched: [],
    correction: "",
    next: { point: "index", level: "question", say: "How do you find a link?" },
  });
});

test("a quote may leave out a sentence between two that the reader wrote", () => {
  const answer = "I store the row. The second press finds it. Then I call the company.";
  const met = (quote: string) => read(quote, "end_turn", "met", "", answer)?.met.length;
  expect(met("I store the row. Then I call the company.")).toBe(1);
  expect(met("I store the row. Then I tell the shop.")).toBe(0);
});

test("a quote the reader never wrote leaves the point open, with its written question", () => {
  expect(read("I use a write-through cache")).toEqual({
    met: [],
    touched: [],
    correction: "",
    next: { point: "cache", level: "question", say: "cache?" },
  });
});

test("a point that the words only touch stays open, with what they leave out", () => {
  const lacks = "Says where links are kept, not what happens when one changes";
  expect(read("hot links in Redis", "end_turn", "partial", lacks)).toMatchObject({
    met: [],
    touched: [{ id: "cache", quote: "hot links in Redis", lacks }],
    next: { point: "cache" },
  });
});

test("an unfinished answer from the model is not used", () => {
  expect(read("hot links in Redis", "max_tokens")).toBeUndefined();
});
