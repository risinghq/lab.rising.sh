import { describe, expect, test } from "bun:test";
import { addPart, connect, joinSteps, relabel, removeEdge, removePart, rename } from "./diagram.ts";

const text = (...lines: string[]) => lines.join("\n");

describe("joinSteps", () => {
  test("reads arrows, chains and lone components, and skips notes", () => {
    const { nodes, edges } = joinSteps(
      [],
      text(
        "Client -> URL service: POST /urls",
        "cache misses go to the db",
        "URL service --> Cache -> Postgres: on miss: read",
        "[Redis]",
      ),
    );
    expect(nodes.map((node) => node.name)).toEqual([
      "Client",
      "URL service",
      "Cache",
      "Postgres",
      "Redis",
    ]);
    expect(edges.map(({ from, to, label }) => [from, to, label])).toEqual([
      ["client", "url service", "POST /urls"],
      ["url service", "cache", ""],
      ["cache", "postgres", "on miss: read"],
    ]);
  });

  test("a component is one node across steps, and belongs to the step that added it", () => {
    const { nodes, edges } = joinSteps(
      ["Client -> URL service: GET /abc", "URL service -> Redis"],
      "url  service -> Postgres: on miss\nURL service -> Redis",
    );
    expect(nodes.map(({ name, current }) => [name, current])).toEqual([
      ["Client", false],
      ["URL service", false],
      ["Redis", false],
      ["Postgres", true],
    ]);
    expect(edges.filter((edge) => edge.line !== undefined)).toEqual([
      { from: "url service", to: "postgres", label: "on miss", line: 0 },
    ]);
  });
});

describe("edits", () => {
  const start = text("Client -> API: GET /", "my note", "API -> Redis");

  const cases: [string, string, string][] = [
    ["add a component", addPart("", "Queue"), "[Queue]"],
    ["add after the last line", addPart("my note\n\n", "Queue"), text("my note", "[Queue]")],
    [
      "connect a lone component",
      connect(
        text("[Queue]", "my note"),
        { from: "Queue", to: "Worker", label: "" },
        { from: "Worker", to: "S3", label: "put  file" },
      ),
      text("my note", "Queue -> Worker", "Worker -> S3: put file"),
    ],
    [
      "a name cannot hold an arrow or a colon",
      connect("", { from: "a -> b", to: "c: d", label: "" }),
      "a b -> c d",
    ],
    [
      "label",
      relabel(start, 2, "get  key"),
      text("Client -> API: GET /", "my note", "API -> Redis: get key"),
    ],
    ["clear a label", relabel(start, 0, ""), text("Client -> API", "my note", "API -> Redis")],
    ["label an arrow of a chain", relabel("A -> B -> C", 0, "x"), text("A -> B: x", "B -> C")],
    [
      "rename everywhere",
      rename(start, "api", "Gateway"),
      text("Client -> Gateway: GET /", "my note", "Gateway -> Redis"),
    ],
    [
      "remove an arrow and keep its components",
      removeEdge(start, 2),
      text("Client -> API: GET /", "my note", "[Redis]"),
    ],
    [
      "remove a component and keep its neighbours",
      removePart(start, "api"),
      text("my note", "[Client]", "[Redis]"),
    ],
  ];
  for (const [name, actual, expected] of cases) {
    test(name, () => expect(actual).toBe(expected));
  }
});
