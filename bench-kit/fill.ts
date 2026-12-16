/**
 * Puts an experiment's measured figures into the text that quotes them.
 *
 * The experiment's `bench/figures.ts` imports `../results.json` and exports
 * `figures`, each one a string named by a key, and `files`, the paths of the
 * texts that quote them, from the experiment's folder. A text marks each place
 * as `⟨key⟩`. `bun ../../bench-kit/fill.ts` in the experiment's folder replaces
 * every mark, and `fill.test.ts` fails while a mark is left or a figure is
 * quoted nowhere.
 */

import { join, resolve } from "node:path";

export interface FigureSet {
  files: string[];
  figures: Record<string, string>;
}

export const mark = /⟨([^⟩]*)⟩/g;

/** Replaces each `⟨key⟩` with its figure. A key with no figure throws. */
export function fill(text: string, figures: Record<string, string>): string {
  return text.replace(mark, (_, key: string) => {
    const figure = figures[key];
    if (figure === undefined) throw new Error(`No figure is named ${key}`);
    return figure;
  });
}

/** A markdown table. */
export function table(head: string[], rows: (string | number)[][]): string {
  const line = (cells: (string | number)[]) => `| ${cells.join(" | ")} |`;
  return [line(head), line(head.map(() => "---")), ...rows.map(line)].join("\n");
}

/** The figures of the experiment in `folder`, with `files` made absolute. */
export async function figureSet(folder: string): Promise<FigureSet> {
  const { files, figures } = (await import(join(folder, "bench/figures.ts"))) as FigureSet;
  return { files: files.map((file) => join(folder, file)), figures };
}

if (import.meta.main) {
  const { files, figures } = await figureSet(resolve(Bun.argv[2] ?? "."));
  for (const file of files) {
    await Bun.write(file, fill(await Bun.file(file).text(), figures));
    console.log(`filled ${file}`);
  }
}
