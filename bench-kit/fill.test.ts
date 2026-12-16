import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { figureSet, fill, mark } from "./fill";

const root = fileURLToPath(new URL("..", import.meta.url));
const scan = (pattern: string) => Array.from(new Bun.Glob(pattern).scanSync({ cwd: root, absolute: true }));

test("fill puts each figure in its place and refuses a key it has no figure for", () => {
  expect(fill("⟨a⟩ of ⟨b⟩, ⟨a⟩", { a: "1,519 MB", b: "57 s" })).toBe("1,519 MB of 57 s, 1,519 MB");
  expect(() => fill("⟨a⟩ and ⟨typo⟩", { a: "1" })).toThrow("No figure is named typo");
});

test("no page or lesson keeps a mark for a figure", () => {
  const marked = [...scan("experiments/*/README.md"), ...scan("skills/**/*.md")].filter((file) =>
    new RegExp(mark.source).test(readFileSync(file, "utf8")),
  );
  expect(marked).toEqual([]);
});

const measured = scan("experiments/*/bench/figures.ts").filter((file) => existsSync(join(dirname(file), "../results.json")));

test.each(measured.map((file) => dirname(dirname(file))))("%s quotes every figure its results give", async (folder) => {
  const { files, figures } = await figureSet(folder);
  expect(files.length).toBeGreaterThan(0);
  // Prose wraps, so a figure may break across lines.
  const flat = (text: string) => text.replace(/\s+/g, " ");
  const texts = await Promise.all(files.map(async (file) => flat(await Bun.file(file).text())));
  const unquoted = Object.entries(figures)
    .filter(([, figure]) => !texts.some((text) => text.includes(flat(figure))))
    .map(([key, figure]) => `${key}: ${figure}`);
  expect(unquoted).toEqual([]);
});
