import { conceptPage } from "../../shared/addresses.ts";
import type { PracticeQuestion } from "../../shared/question.ts";
import { stepTitle } from "../../shared/steps.ts";
import { score, stepMet, type Score } from "./score.ts";
import { formatClock, isBlank, type Attempt } from "./store.ts";

export interface StepResult {
  title: string;
  state: "met" | "missed" | "unchecked";
  /** The time of a checked step, or why it does not count. */
  note: string;
  /** The reader took more than one and a half times the suggested minutes. */
  slow: boolean;
}

export interface Gap {
  point: string;
  concept?: { href: string; title: string } | undefined;
}

export interface StepGaps {
  step: string;
  gaps: Gap[];
}

export interface Results {
  verdict: string;
  detail: string;
  steps: StepResult[];
  gaps: StepGaps[];
}

export function results(question: PracticeQuestion, attempt: Attempt): Results {
  const gaps: StepGaps[] = [];

  const steps = question.steps.map((step, index): StepResult => {
    const work = attempt.steps[index]!;
    const title = stepTitle(step);
    const missed: Gap[] = [];
    for (const point of work.checked ? step.points : []) {
      if (!point.required || work.ticked.includes(point.id)) continue;
      missed.push({
        point: point.text,
        concept: point.concept
          ? {
              href: conceptPage(point.concept),
              title: question.conceptTitles[point.concept]!,
            }
          : undefined,
      });
    }
    if (missed.length) gaps.push({ step: title, gaps: missed });
    return {
      title,
      state: !work.checked ? "unchecked" : stepMet(step, work.ticked) ? "met" : "missed",
      note: work.checked
        ? `${formatClock(work.seconds)} of ${step.minutes}:00`
        : isBlank(work)
          ? "Skipped"
          : "Not checked",
      slow: work.checked && work.seconds > step.minutes * 90,
    };
  });

  return { ...summary(score(question.steps, attempt), question.steps.length), steps, gaps };
}

function summary(result: Score, total: number): Pick<Results, "verdict" | "detail"> {
  const { checked, required, requiredMet, points, pointsMet } = result;
  if (checked === 0) {
    return {
      verdict: "No step checked.",
      detail: "Only the steps you check count. Try again, and do the ones you want.",
    };
  }
  const open = required - requiredMet;
  const all = checked === total;
  const counts = `${requiredMet} of ${required} required points, and ${pointsMet} of ${points} in all`;
  return {
    verdict:
      open > 0
        ? `${open} required ${open === 1 ? "point" : "points"} to work on.`
        : all
          ? "Every required point met."
          : "Every required point met in the steps you checked.",
    detail: all
      ? `You met ${counts}.`
      : `You checked ${checked} of ${total} steps. There you met ${counts}.`,
  };
}
