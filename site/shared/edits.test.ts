import { describe, expect, test } from "bun:test";
import { applyEdits, type DiagramEdit } from "./edits.ts";

const edit = (what: DiagramEdit["do"], part: string, to = "", label = ""): DiagramEdit => ({
  do: what,
  part,
  to,
  label,
});

const EARLIER = ["Client -> API: POST /orders"];
const TEXT = "API -> Cache: reads the price\nAPI -> Postgres: saves the order\na note";

describe("applyEdits", () => {
  const changes: [string, DiagramEdit[], string][] = [
    [
      "puts a part between two others",
      [
        edit("connect", "API", "Queue", "saves the order"),
        edit("connect", "Queue", "Postgres"),
        edit("disconnect", "API", "Postgres"),
      ],
      "API -> Cache: reads the price\na note\nAPI -> Queue: saves the order\nQueue -> Postgres",
    ],
    [
      "finds a part by its new name after a rename",
      [edit("rename", "cache", "Redis"), edit("relabel", "API", "redis", "takes a token")],
      "API -> Redis: takes a token\nAPI -> Postgres: saves the order\na note",
    ],
    [
      "keeps the parts at the other ends of what it removes",
      [edit("disconnect", "API", "Cache"), edit("remove", "Postgres")],
      "a note\n[Cache]\n[API]",
    ],
  ];
  test.each(changes)("%s", (_, edits, text) => {
    const edited = applyEdits(EARLIER, TEXT, edits);
    expect(edited.text).toBe(text);
    expect(edited.done).toHaveLength(edits.length);
    expect(edited.refused).toEqual([]);
  });

  const refusals: [string, DiagramEdit, string][] = [
    ["a part that is there", edit("add", "cache"), "Cache is already in the diagram."],
    ["an unknown part", edit("remove", "Queue"), "Queue is not in the diagram."],
    [
      "a part of an earlier step",
      edit("remove", "Client"),
      "An earlier step added Client. Remove it there.",
    ],
    [
      "a name that is taken",
      edit("rename", "Cache", "postgres"),
      "Postgres is already in the diagram.",
    ],
    [
      "an arrow of an earlier step",
      edit("disconnect", "Client", "API"),
      "An earlier step added the arrow from Client to API. Remove it there.",
    ],
    [
      "an arrow that is there",
      edit("connect", "API", "Cache"),
      "API already has that arrow to Cache.",
    ],
    [
      "an arrow that is not there",
      edit("relabel", "Cache", "API", "x"),
      "There is no arrow from Cache to API.",
    ],
  ];
  test.each(refusals)("refuses %s and says why", (_, one, reason) => {
    expect(applyEdits(EARLIER, TEXT, [one])).toEqual({
      text: TEXT,
      renamed: [],
      done: [],
      refused: [reason],
    });
  });

  test("removes only the arrow that the label names", () => {
    const two = "API -> Cache: reads\nAPI -> Cache: writes";
    expect(applyEdits([], two, [edit("disconnect", "API", "Cache", "Writes")]).text).toBe(
      "API -> Cache: reads",
    );
    expect(applyEdits([], two, [edit("disconnect", "API", "Cache")]).text).toBe("[API]\n[Cache]");
  });
});
