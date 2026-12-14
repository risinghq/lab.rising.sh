import { startDue } from "../../src/scheduler";
import { rounded } from "../cost";
import { JOBS, type Lab } from "../lab";

const SECONDS = 60;
/** The other transaction ends here. */
const ENDS_AT = 40;
const A_SECOND = Math.min(10_000, JOBS / 5 / SECONDS);
const BATCH = 500;

/** The middle time of a start, second by second, at a steady pace. */
async function steady(lab: Lab, withReader: boolean) {
  await lab.clear();
  await lab.makeDue(A_SECOND * SECONDS);
  const reader = withReader ? await lab.sql.reserve() : null;
  if (reader) {
    await reader`BEGIN ISOLATION LEVEL REPEATABLE READ`;
    await reader`SELECT count(*) FROM workers`;
  }
  const medians: number[] = [];
  const perSecond = A_SECOND / BATCH;
  const began = performance.now();
  for (let second = 0; second < SECONDS; second++) {
    if (reader && second === ENDS_AT) await reader`COMMIT`;
    const times: number[] = [];
    for (let n = 0; n < perSecond; n++) {
      const at = began + (second + n / perSecond) * 1000;
      if (at > performance.now()) await Bun.sleep(at - performance.now());
      const from = performance.now();
      await startDue(lab.sql, true, BATCH);
      times.push(performance.now() - from);
    }
    medians.push(rounded(times.sort((a, b) => a - b)[times.length >> 1]!));
  }
  reader?.release();
  return { took: rounded((performance.now() - began) / 1000), medianMs: medians };
}

export async function openTransaction(lab: Lab) {
  return {
    perSecond: A_SECOND,
    batch: BATCH,
    endsAt: ENDS_AT,
    alone: await steady(lab, false),
    withReader: await steady(lab, true),
  };
}
