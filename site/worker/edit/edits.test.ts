import { expect, test } from "bun:test";
import type { DiagramEdit } from "../../shared/edits.ts";
import { readEdits } from "./edits.ts";

const request = {
  command: "Put a load balancer in front of the API, and it forwards each request.",
  diagram: "Client -> API server: POST /orders",
};

function read(edits: DiagramEdit[], stop_reason = "end_turn") {
  return readEdits(request, {
    stop_reason,
    content: [{ type: "text", text: JSON.stringify({ edits }) }],
    usage: { input_tokens: 0, output_tokens: 0 },
  })?.edits;
}

const asked: DiagramEdit = {
  do: "connect",
  part: "load balancer",
  to: "api server",
  label: "forwards each request",
};

test("an edit uses the diagram's names and the reader's words", () => {
  expect(read([asked])).toEqual([{ ...asked, part: "Load balancer", to: "API server" }]);
  expect(read([{ ...asked, label: "POST /orders" }])?.[0]?.label).toBe("POST /orders");
});

test("what the reader did not ask for is dropped", () => {
  expect(read([{ do: "add", part: "Kafka", to: "", label: "" }])).toEqual([]);
  expect(read([{ ...asked, label: "round robin" }])?.[0]?.label).toBe("");
  const made = { do: "relabel", part: "Client", to: "API server", label: "round robin" } as const;
  expect(read([made])).toEqual([]);
});

test("a reply that was cut off cannot be used", () => {
  expect(read([asked], "max_tokens")).toBeUndefined();
});
