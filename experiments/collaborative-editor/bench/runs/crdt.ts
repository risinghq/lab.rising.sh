import * as Y from "yjs";
import { type Change, composeAll } from "../../src/change";
import { away } from "../away";
import type { Lab } from "../lab";
import { median, timed } from "../timing";

const TIMES = 5;

/** The same paper and the same offline work, in Yjs and in this design. */
export async function crdt(lab: Lab) {
  const { trace } = lab;
  const { document, log } = write(trace.edits);
  if (textOf(document) !== trace.text) throw new Error("Yjs has another text");
  const state = Y.encodeStateAsUpdate(document);

  const result = {
    edits: trace.edits.length,
    text: Buffer.byteLength(trace.text),
    ours: {
      log: sum(trace.edits.map((change) => JSON.stringify(change).length)),
      openMs: await medianOf(() => JSON.parse(JSON.stringify(trace.text))),
    },
    yjs: {
      log: sum(log),
      state: state.byteLength,
      stateV2: Y.encodeStateAsUpdateV2(document).byteLength,
      openMs: await medianOf(() => textOf(load(state))),
    },
    away: await returnWithYjs(lab),
  };
  console.log(`  ${JSON.stringify(result)}`);
  return result;
}

/** Two copies of the paper change apart from each other, and then exchange what they miss. */
async function returnWithYjs(lab: Lab) {
  const { text, missed, written } = away(lab.trace);
  const server = new Y.Doc();
  server.getText().insert(0, text);
  const state = Y.encodeStateAsUpdate(server);
  for (const change of missed) edit(server, change);

  const receive: number[] = [];
  let down = 0;
  let up = 0;
  for (let i = 0; i < TIMES; i++) {
    const own = load(state);
    edit(own, written);
    const toOwn = Y.encodeStateAsUpdate(server, Y.encodeStateVector(own));
    const toServer = Y.encodeStateAsUpdate(own, Y.encodeStateVector(server));
    receive.push((await timed(() => Y.applyUpdate(own, toOwn))).ms);
    down = toOwn.byteLength;
    up = toServer.byteLength;
  }
  return {
    missed: missed.length,
    yjs: { down, up, receiveMs: median(receive) },
    ours: {
      down: Buffer.byteLength(JSON.stringify(composeAll(missed))),
      up: Buffer.byteLength(JSON.stringify(written)),
    },
  };
}

/** Types the edits in a new document, and keeps the size of what each adds to a log. */
function write(edits: Change[]): { document: Y.Doc; log: number[] } {
  const document = new Y.Doc();
  const log: number[] = [];
  document.on("update", (update: Uint8Array) => log.push(update.byteLength));
  for (const change of edits) edit(document, change);
  return { document, log };
}

function edit(document: Y.Doc, change: Change): void {
  document.transact(() => {
    const text = document.getText();
    let at = 0;
    for (const part of change)
      if (typeof part === "string") {
        text.insert(at, part);
        at += part.length;
      } else if (part > 0) at += part;
      else text.delete(at, -part);
  });
}

function load(state: Uint8Array): Y.Doc {
  const document = new Y.Doc();
  Y.applyUpdate(document, state);
  return document;
}

const textOf = (document: Y.Doc) => document.getText().toString();

async function medianOf(work: () => unknown): Promise<number> {
  const times: number[] = [];
  for (let i = 0; i < TIMES; i++) times.push((await timed(work)).ms);
  return median(times);
}

const sum = (numbers: number[]) =>
  numbers.reduce((total, number) => total + number, 0);
