import { expect, test } from "bun:test";
import type { SaidArrow } from "../../shared/draw.ts";
import { readArrows } from "./arrows.ts";

const request = {
  answer: "The client posts the link to the API. Two workers read jobs from the queue.",
  diagram: "Browser -> Edge cache: GET /abc\n[API gateway]",
};

function read(arrows: SaidArrow[], stop_reason = "end_turn") {
  return readArrows(request, {
    stop_reason,
    content: [{ type: "text", text: JSON.stringify({ arrows }) }],
    usage: { input_tokens: 0, output_tokens: 0 },
  })?.arrows;
}

const said: SaidArrow = {
  from: "client",
  to: "API",
  label: "posts the link",
  quote: "The client posts the link to the API.",
};

test("an arrow keeps the reader's words, and a name in small letters gets a capital", () => {
  expect(read([said])).toEqual([{ ...said, from: "Client" }]);
  expect(read([{ ...said, from: "worker", to: "queue", label: "" }])).toEqual([
    { ...said, from: "Worker", to: "Queue", label: "" },
  ]);
});

test("a label can leave words out, but not add one or move one", () => {
  const labelled = (label: string) => read([{ ...said, label }])?.[0]?.label;
  expect(labelled("posts link to API")).toBe("posts link to API");
  expect(labelled("posts the short link")).toBe("");
  expect(labelled("link the posts")).toBe("");
});

test("a part of the diagram keeps its name", () => {
  expect(read([{ ...said, to: "api gateway" }])?.[0]?.to).toBe("API gateway");
});

test("what the reader did not write is not drawn", () => {
  expect(read([{ ...said, to: "Kafka" }])).toEqual([]);
  expect(read([{ ...said, quote: "The client sends the link to a load balancer." }])).toEqual([]);
  expect(read([{ ...said, label: "POST /links" }])).toEqual([
    { ...said, from: "Client", label: "" },
  ]);
});

test("an arrow is drawn once, and not again when the diagram has it", () => {
  expect(read([said, { ...said, from: "Client" }])).toHaveLength(1);
  expect(read([{ ...said, from: "browser", to: "edge cache", label: "" }])).toEqual([]);
});

test("an unfinished reply from the model is not used", () => {
  expect(read([said], "max_tokens")).toBeUndefined();
});
