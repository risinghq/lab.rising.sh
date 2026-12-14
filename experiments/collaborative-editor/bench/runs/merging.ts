import { type Change, composeAll, transform } from "../../src/change";
import { away } from "../away";
import type { Lab } from "../lab";
import { median, timed } from "../timing";

const TIMES = 5;

/** Moves what someone wrote offline past everything they missed, edit by edit and all at once. */
export async function merging(lab: Lab) {
  const { missed, written } = away(lab.trace);
  const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

  const oneByOne: number[] = [];
  const joined: number[] = [];
  const afterJoined: number[] = [];
  let all: Change = [];
  for (let i = 0; i < TIMES; i++) {
    oneByOne.push((await timed(() => moveBoth(written, missed))).ms);
    const joining = await timed(() => composeAll(missed));
    all = joining.value;
    joined.push(joining.ms);
    afterJoined.push((await timed(() => moveBoth(written, [all]))).ms);
  }
  const result = {
    edits: missed.length,
    oneByOne: { ms: median(oneByOne), bytes: bytes(missed) },
    atOnce: {
      joinMs: median(joined),
      ms: median(afterJoined),
      bytes: bytes(all),
    },
  };
  console.log(`  ${JSON.stringify(result)}`);
  return result;
}

/** What an editor does: its own change passes each edit, and each edit passes its change. */
function moveBoth(own: Change, others: Change[]): void {
  for (const other of others) {
    transform(other, own, true);
    own = transform(own, other, false);
  }
}
