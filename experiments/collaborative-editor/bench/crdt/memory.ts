import type { Trace } from "../trace";
import { AUTHORS, forEachKind, type Kind } from "./copies";

const CHILD = new URL("./memory-child.ts", import.meta.url).pathname;

/** The heap that the opened paper takes, each in a process of its own. */
export async function memory(trace: Trace) {
  const sizes = await forEachKind(async (create, kind) => {
    const copy = create(AUTHORS[0]);
    for (const change of trace.edits) copy.edit(change);
    return heapOf(kind, copy.missedBy());
  });
  const result = { text: Buffer.byteLength(trace.text), ...sizes };
  console.log(`  ${JSON.stringify(result)}`);
  return result;
}

async function heapOf(kind: Kind, state: Uint8Array): Promise<number> {
  const child = Bun.spawn(["bun", CHILD, kind], { stdin: state });
  const output = await new Response(child.stdout).text();
  if (await child.exited) throw new Error(`The ${kind} child failed`);
  return Number(output);
}
