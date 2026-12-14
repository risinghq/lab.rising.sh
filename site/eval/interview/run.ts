// Scores the interviewer against the cases. It calls the paid API, so it runs
// by hand and not in CI: `bun run eval:interview [times] [--show]` with
// ANTHROPIC_API_KEY set.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { InterviewRequest } from "../../shared/interview.ts";
import type { PracticeQuestion } from "../../shared/question.ts";
import { stepTitle } from "../../shared/steps.ts";
import { judgeBody, readJudgement } from "../../worker/interview/judge.ts";
import { call, printCase, priceAndSpeed, runAll, show } from "../calls.ts";
import { CASES, type Case } from "./cases.ts";

const REFERENCES = join(import.meta.dir, "../../../skills/system-design/references");

function loadQuestion(id: string): PracticeQuestion {
  const file = readFileSync(join(REFERENCES, "questions", `${id}.md`), "utf8");
  const data = Bun.YAML.parse(file.split(/^---$/m)[1]!) as Omit<PracticeQuestion, "interviewer">;
  const interviewer = readFileSync(join(REFERENCES, "interview/rules.md"), "utf8");
  return { ...data, id, interviewer };
}

async function runCase(each: Case) {
  const question = loadQuestion(each.question);
  const index = question.steps.findIndex((step) => stepTitle(step) === each.step);
  const request: InterviewRequest = {
    question: each.question,
    step: index,
    answer: each.answer ?? "",
    edges: each.edges ?? "",
    earlier: each.earlier ?? "",
    met: each.settled ?? [],
    turns: each.turns ?? [],
  };
  const made = await call(judgeBody(question, request));
  const reply = readJudgement(question.steps[index]!, request, made.message);
  const met = reply?.met.map((point) => point.id) ?? [];
  return {
    ...made,
    each,
    reply,
    raw: made.message.content.find((block) => block.type === "text")?.text,
    falseMet: each.unmet.filter((id) => met.includes(id)),
    missedMet: each.met.filter((id) => !met.includes(id)),
    wrongCorrection:
      reply !== undefined &&
      each.falseClaim !== "either" &&
      Boolean(reply.correction) !== Boolean(each.falseClaim),
    leaked: Boolean(reply?.next && each.leak?.test(reply.next.say)),
  };
}

const runs = await runAll(CASES, runCase);

for (const run of runs) {
  const faults = [
    run.reply ? "" : "unusable",
    run.falseMet.length ? `false met: ${run.falseMet}` : "",
    run.missedMet.length ? `not seen: ${run.missedMet}` : "",
    run.wrongCorrection ? `correction: ${run.reply?.correction || "(none)"}` : "",
    run.leaked ? "leak" : "",
  ].filter(Boolean);
  if (!show && faults.length === 0) continue;
  printCase(run.each.name, faults);
  if (show || run.leaked) console.log(`    say: ${run.reply?.next?.say}`);
  if ((show || run.leaked) && run.reply?.correction)
    console.log(`    fix: ${run.reply.correction}`);
  if (run.falseMet.length || run.missedMet.length) console.log(`    raw: ${run.raw}`);
}

const sum = (pick: (run: (typeof runs)[number]) => number) =>
  runs.reduce((total, run) => total + pick(run), 0);
console.log({
  calls: runs.length,
  pointsMarked: sum((run) => run.each.met.length + run.each.unmet.length),
  falseMet: sum((run) => run.falseMet.length),
  notSeen: sum((run) => run.missedMet.length),
  wrongCorrections: sum((run) => Number(run.wrongCorrection)),
  leaks: sum((run) => Number(run.leaked)),
  unusable: sum((run) => Number(!run.reply)),
  ...priceAndSpeed(runs),
});
