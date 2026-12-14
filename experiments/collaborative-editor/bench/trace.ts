import { mkdirSync } from "node:fs";
import type { Change } from "../src/change";

/**
 * Every keystroke of a 17-page paper, recorded by Martin Kleppmann and
 * published under CC BY 4.0: https://github.com/automerge/automerge-perf
 */
const SOURCE =
  "https://raw.githubusercontent.com/automerge/automerge-perf/da212e984c777d31ee7d888f82637288aa4c61d3/edit-by-index/editing-trace.js";

/** `[position, characters deleted, text inserted]`, one to a line. */
type Keystroke = [at: number, deleted: number, inserted?: string];

export interface Trace {
  edits: Change[];
  text: string;
}

/** Reads the recorded paper, and downloads it the first time. */
export async function readTrace(directory: string): Promise<Trace> {
  mkdirSync(directory, { recursive: true });
  const path = `${directory}/editing-trace.js`;
  if (!(await Bun.file(path).exists())) await download(path);
  return parse(await Bun.file(path).text());
}

async function download(path: string): Promise<void> {
  const response = await fetch(SOURCE);
  if (!response.ok) throw new Error(`The trace answered ${response.status}`);
  await Bun.write(path, await response.text());
}

/** The file is a program. Its data is JSON, so nothing in it has to run. */
function parse(program: string): Trace {
  const lines = program.split("\n");
  const keystrokes = lines
    .filter((line) => line.startsWith("  ["))
    .map((line): Keystroke => JSON.parse(line.replace(/,$/, "")));
  const prefix = "const finalText = ";
  const last = lines.find((line) => line.startsWith(prefix))!;
  return {
    edits: keystrokes.map(toChange).filter((change) => change.length > 0),
    text: JSON.parse(last.slice(prefix.length).replace(/;$/, "")),
  };
}

function toChange([at, deleted, inserted]: Keystroke): Change {
  const change: Change = [];
  if (at && (deleted || inserted)) change.push(at);
  if (deleted) change.push(-deleted);
  if (inserted) change.push(inserted);
  return change;
}

/** The first `count` edits of someone who types the paper, and then types it again above itself. */
export function typed({ edits }: Trace, count: number): Change[] {
  return Array.from({ length: count }, (_, i) => edits[i % edits.length]!);
}
