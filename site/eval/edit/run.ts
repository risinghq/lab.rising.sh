// Each run calls the paid API, so CI leaves it out.

import { applyEdits } from "../../shared/edits.ts";
import { editsBody, readEdits } from "../../worker/edit/edits.ts";
import { call, printCase, priceAndSpeed, runAll, show } from "../calls.ts";
import { CASES, DIAGRAM, type EditCase } from "./cases.ts";
import { faultsOf } from "./faults.ts";

async function runCase(each: EditCase) {
  const request = { command: each.command, diagram: each.diagram ?? DIAGRAM };
  const made = await call(editsBody(request));
  const reply = readEdits(request, made.message);
  const { text } = applyEdits([], request.diagram, reply?.edits ?? []);
  return { ...made, each, text, faults: reply ? faultsOf(each, text) : ["unusable"] };
}

const runs = await runAll(CASES, runCase);

for (const run of runs) {
  if (!show && run.faults.length === 0) continue;
  printCase(run.each.name, run.faults);
  for (const line of run.text.split("\n")) console.log(`    ${line}`);
}

console.log({
  calls: runs.length,
  wrong: runs.filter((run) => run.faults.length).length,
  ...priceAndSpeed(runs),
});
