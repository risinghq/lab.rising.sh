// Scores the arrows read from an answer against the cases. It calls the paid
// API, so it runs by hand: `bun run eval:draw [times] [--show]`.

import { arrowsBody, readArrows } from "../../worker/draw/arrows.ts";
import { call, printCase, priceAndSpeed, runAll, show } from "../calls.ts";
import { CASES, type DrawCase } from "./cases.ts";

/** True when an arrow is the one that a "from > to" pattern names. */
function matches(pattern: string, arrow: { from: string; to: string }): boolean {
  const [from, to] = pattern.split(" > ");
  const is = (side: string, name: string) => new RegExp(`^(${side})$`, "i").test(name);
  return is(from!, arrow.from) && is(to!, arrow.to);
}

async function runCase(each: DrawCase) {
  const request = { answer: each.answer, diagram: each.diagram ?? "" };
  const made = await call(arrowsBody(request));
  const reply = readArrows(request, made.message);
  const arrows = reply?.arrows ?? [];
  const fair = [...each.arrows, ...(each.either ?? [])];
  return {
    ...made,
    each,
    arrows,
    unusable: !reply,
    missing: each.arrows.filter((pattern) => !arrows.some((arrow) => matches(pattern, arrow))),
    extra: arrows.filter((arrow) => !fair.some((pattern) => matches(pattern, arrow))),
    twice: arrows.length - new Set(arrows.map(({ from, to }) => `${from}>${to}`)).size,
    unlabelled: arrows.filter((arrow) => !arrow.label).length,
  };
}

const runs = await runAll(CASES, runCase);

for (const run of runs) {
  const faults = [
    run.unusable ? "unusable" : "",
    run.missing.length ? `missing: ${run.missing.join(", ")}` : "",
    run.extra.length ? `extra: ${run.extra.map(({ from, to }) => `${from} > ${to}`)}` : "",
  ].filter(Boolean);
  if (!show && faults.length === 0) continue;
  printCase(run.each.name, faults);
  for (const { from, to, label } of run.arrows) console.log(`    ${from} -> ${to}: ${label}`);
}

const sum = (pick: (run: (typeof runs)[number]) => number) =>
  runs.reduce((total, run) => total + pick(run), 0);
console.log({
  calls: runs.length,
  arrowsMarked: sum((run) => run.each.arrows.length),
  missing: sum((run) => run.missing.length),
  extra: sum((run) => run.extra.length),
  sameTwoParts: sum((run) => run.twice),
  withoutLabel: sum((run) => run.unlabelled),
  unusable: sum((run) => Number(run.unusable)),
  ...priceAndSpeed(runs),
});
