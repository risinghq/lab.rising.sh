import { expect, test } from "bun:test";
import { Glob } from "bun";
import { boxesAndColumns } from "./narrow.ts";

const references = `${import.meta.dir}/../../../skills/system-design/references`;

test("a phone lists every column that a lesson's tables have", async () => {
  let diagrams = 0;
  for await (const path of new Glob("**/*.md").scan(references)) {
    const text = await Bun.file(`${references}/${path}`).text();
    for (const [, source] of text.matchAll(/^```mermaid\n(erDiagram[\s\S]*?)^```/gm)) {
      const { boxes, tables } = boxesAndColumns(source!);
      const lines = source!
        .split("\n")
        .filter((line) => line.trim() && !/[{}]|--|erDiagram/.test(line));
      const listed = tables.flatMap(({ columns }) => columns).length;
      expect({ path, columns: listed }).toEqual({ path, columns: lines.length });
      expect(boxes).not.toMatch(/ \{$/m);
      diagrams++;
    }
  }
  expect(diagrams).toBeGreaterThan(10);
});
