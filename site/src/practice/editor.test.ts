import { expect, test } from "bun:test";
import { editor } from "./editor.ts";
import { scratchSheet } from "./scratch-sheet.ts";

const START = "Client -> API\nAPI -> Redis";

test("undo and redo walk through every kind of change, and a reset can be undone", () => {
  editor.open(scratchSheet(START));
  const states = [editor.text];
  const did = (act: () => void) => {
    act();
    states.push(editor.text);
  };

  editor.select({ kind: "part", key: "redis" });
  did(() => editor.remove());
  did(() => editor.add("Postgres"));
  did(() => ["Client", "Client ->", "Client -> API"].forEach((text) => editor.type(text)));
  editor.move({ client: { x: 5, y: 5 } });
  did(() => editor.reset());

  expect(editor.text).toBe(START);
  expect(editor.canReset).toBe(false);
  editor.undo();
  expect(editor.places).toEqual({ client: { x: 5, y: 5 } });
  editor.undo();
  expect(editor.places).toBeUndefined();
  for (const text of states.slice(0, 3).reverse()) {
    editor.undo();
    expect(editor.text).toBe(text);
  }
  expect(editor.canUndo).toBe(false);

  editor.redo();
  expect(editor.text).toBe(states[1]!);
  editor.add("Queue");
  expect(editor.canRedo).toBe(false);
});

test("one undo takes a whole command back, and a part it renamed keeps its place", () => {
  editor.open(scratchSheet(START));
  editor.move({ redis: { x: 1, y: 2 } });
  editor.apply([
    { do: "rename", part: "Redis", to: "Cache", label: "" },
    { do: "connect", part: "API", to: "Postgres", label: "saves" },
  ]);
  expect(editor.text).toBe("Client -> API\nAPI -> Cache\nAPI -> Postgres: saves");
  expect(editor.places?.cache).toEqual({ x: 1, y: 2 });
  editor.undo();
  expect(editor.text).toBe(START);
});

test("a renamed component keeps its place, and one undo takes both back", () => {
  editor.open(scratchSheet(START));
  editor.move({ api: { x: 1, y: 2 } });
  editor.select({ kind: "part", key: "api" });
  editor.rename("Gateway");
  expect(editor.places?.gateway).toEqual({ x: 1, y: 2 });
  editor.undo();
  expect(editor.text).toBe(START);
  expect(editor.places).toEqual({ api: { x: 1, y: 2 } });
});
