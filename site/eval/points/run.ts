// Each run calls the paid API, so CI leaves it out.

import { pointsBody, readPoints } from "../../worker/points/points.ts";
import { call, printCase, priceAndSpeed, runAll, show } from "../calls.ts";
import { CASES, type PointsCase } from "./cases.ts";

async function runCase(each: PointsCase) {
  const request = { answer: each.answer ?? "", speech: each.speech };
  const made = await call(pointsBody(request));
  const reply = readPoints(request, made.message);
  const lines = (reply?.answer ?? request.answer).split("\n").filter(Boolean);
  const found = (pattern: string) => lines.some((line) => new RegExp(pattern, "i").test(line));
  return {
    ...made,
    each,
    lines,
    unusable: !reply,
    missing: each.has.filter((pattern) => !found(pattern)),
    wrong: (each.lacks ?? []).filter(found),
    tooMany: Math.max(0, lines.length - each.lines),
  };
}

const runs = await runAll(CASES, runCase);

for (const run of runs) {
  const faults = [
    run.unusable ? "unusable" : "",
    run.missing.length ? `missing: ${run.missing.join(", ")}` : "",
    run.wrong.length ? `should be gone: ${run.wrong.join(", ")}` : "",
    run.tooMany ? `${run.tooMany} lines too many` : "",
  ].filter(Boolean);
  if (!show && faults.length === 0) continue;
  printCase(run.each.name, faults);
  for (const line of run.lines) console.log(`    ${line}`);
}

const sum = (pick: (run: (typeof runs)[number]) => number) =>
  runs.reduce((total, run) => total + pick(run), 0);
console.log({
  calls: runs.length,
  missing: sum((run) => run.missing.length),
  shouldBeGone: sum((run) => run.wrong.length),
  linesTooMany: sum((run) => run.tooMany),
  unusable: sum((run) => Number(run.unusable)),
  ...priceAndSpeed(runs),
});
