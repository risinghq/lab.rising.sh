import { dropFirst, type Run } from "../../src/crdt/run";
import { encode } from "../../src/crdt/wire";
import { median, timed } from "../timing";
import type { Trace } from "../trace";
import { AUTHORS, type Copy, forEachKind, OurCopy } from "./copies";

const TIMES = 5;

/** One person types the whole paper, saves it and opens it again. */
export async function paper(trace: Trace) {
  const kinds = await forEachKind(async (create) => {
    const typing: number[] = [];
    let copy: Copy;
    for (let i = 0; i < TIMES; i++) {
      copy = create(AUTHORS[0]);
      const { ms } = await timed(() => {
        for (const change of trace.edits) copy.edit(change);
      });
      typing.push(ms);
    }
    check(copy!, trace);

    const state = copy!.missedBy();
    const opening: number[] = [];
    for (let i = 0; i < TIMES; i++) {
      const opened = create(AUTHORS[1]);
      const { ms } = await timed(() => {
        opened.receive(state);
        return opened.text();
      });
      check(opened, trace);
      opening.push(ms);
    }
    return {
      typeMs: median(typing),
      openMs: median(opening),
      state: state.byteLength,
      log: logOf(create(AUTHORS[0]), trace),
    };
  });
  const result = {
    edits: trace.edits.length,
    text: Buffer.byteLength(trace.text),
    ...kinds,
    kept: whatIsKept(trace),
  };
  console.log(`  ${JSON.stringify(result)}`);
  return result;
}

/** Bytes of all the updates, when each edit is sent on its own. */
function logOf(copy: Copy, trace: Trace): number {
  let total = 0;
  copy.watch((bytes) => (total += bytes));
  for (const change of trace.edits) copy.edit(change);
  return total;
}

/** What our copy holds beside the text, and what it would hold with no runs. */
function whatIsKept(trace: Trace) {
  const copy = new OurCopy(AUTHORS[0]);
  for (const change of trace.edits) copy.edit(change);
  const runs = copy.crdt.runs();
  const deleted = runs.filter(({ text }) => text === null);
  return {
    characters: lengthOf(runs),
    deletedCharacters: lengthOf(deleted),
    runs: runs.length,
    deletedRuns: deleted.length,
    stateWithoutRuns: encode({ runs: runs.flatMap(lettersOf), deleted: [] })
      .byteLength,
  };
}

/** The same run, with each character stored on its own. */
function lettersOf(run: Run): Run[] {
  return Array.from({ length: run.length }, (_, i) => {
    const { text, ...rest } = dropFirst(run, i);
    return { ...rest, length: 1, text: text && text[0]! };
  });
}

const lengthOf = (runs: Run[]) =>
  runs.reduce((sum, { length }) => sum + length, 0);

function check(copy: Copy, trace: Trace): void {
  if (copy.text() !== trace.text) throw new Error("The copy has another text");
}
