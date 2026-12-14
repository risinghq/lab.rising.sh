import { type Change, composeAll } from "../../src/change";
import { away } from "../away";
import { median, timed } from "../timing";
import { typed, type Trace } from "../trace";
import { AUTHORS, type Copy, forEachKind } from "./copies";

const TIMES = 5;
const APART = [1_000, 10_000, 100_000];

/**
 * Two people start from the same paper and lose the connection. How much do
 * they send when they meet again, and how long does one of them take to read it?
 */
export async function returning(trace: Trace) {
  const { text, missed, written } = away(trace);
  const result = {
    away: await meet(text, missed, [written]),
    bothTyped: [] as object[],
  };
  for (const edits of APART) {
    const own = typed(trace, edits);
    result.bothTyped.push({ edits, ...(await meet(text, own, own)) });
  }
  console.log(`  ${JSON.stringify(result)}`);
  return result;
}

async function meet(text: string, there: Change[], here: Change[]) {
  const crdts = await forEachKind(async (create) => {
    const first = create(AUTHORS[2]);
    first.edit([text]);
    const start = first.missedBy();
    const from = (author: number, changes: Change[]): Copy => {
      const copy = create(author);
      copy.receive(start);
      for (const change of changes) copy.edit(change);
      return copy;
    };

    const other = from(AUTHORS[0], there);
    const times: number[] = [];
    let sizes = {};
    for (let i = 0; i < TIMES; i++) {
      const own = from(AUTHORS[1], here);
      const down = other.missedBy(own);
      const up = own.missedBy(other);
      times.push((await timed(() => own.receive(down))).ms);
      sizes = { down: down.byteLength, up: up.byteLength };
      if (i < TIMES - 1) continue;
      other.receive(up);
      if (other.text() !== own.text()) throw new Error("The copies differ");
    }
    return { ...sizes, receiveMs: median(times) };
  });
  return { ...crdts, log: { down: joined(there), up: joined(here) } };
}

/** What our first design sends: the missed changes, joined into one. */
const joined = (changes: Change[]) =>
  Buffer.byteLength(JSON.stringify(composeAll(changes)));
