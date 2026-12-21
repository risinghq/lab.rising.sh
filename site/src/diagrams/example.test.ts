import { describe, expect, test } from "bun:test";
import { exampleDiagram } from "./example.ts";

const design = (...lines: string[]) =>
  ["The design.", "", "```mermaid", ...lines, "```", "", "More."].join("\n");

describe("exampleDiagram", () => {
  test("reads every form that a question may use", () => {
    const lines = [
      "flowchart LR",
      "  Client --> S[API servers, ×30:<br/>check, then work]",
      "  S <-->|charge, callback| P[(Postgres: orders)]",
      "  S -.->|after 412| Q[[Queue]] --> V1[Viewers]",
      "  Q --> V2[Viewers]",
      "  V1 & V2 --> Client",
    ];
    expect(exampleDiagram(design(...lines)).split("\n")).toEqual([
      "Client -> API servers, ×30 (check, then work)",
      "API servers, ×30 (check, then work) -> Postgres (orders): charge, callback",
      "Postgres (orders) -> API servers, ×30 (check, then work)",
      "API servers, ×30 (check, then work) -> Queue: after 412",
      "Queue -> Viewers 1",
      "Queue -> Viewers 2",
      "Viewers 1 -> Client",
      "Viewers 2 -> Client",
    ]);
  });

  test.each([
    ["no diagram", "The design."],
    ["another chart", design("sequenceDiagram", "  A --> B")],
    ["a line with no arrow head", design("flowchart LR", "  A ---|ask| B")],
    ["an unknown shape", design("flowchart LR", "  A --> B{Is it free?}")],
  ])("refuses %s", (_, body) => {
    expect(() => exampleDiagram(body)).toThrow();
  });
});
