import { conceptPage } from "../../shared/addresses.ts";
import type { PracticeQuestion } from "../../shared/question.ts";
import { stepTitle } from "../../shared/steps.ts";
import { score, stepMet } from "./score.ts";
import { formatClock, type Attempt } from "./store.ts";

export interface StepResult {
  title: string;
  state: "met" | "missed" | "unchecked";
  time: string;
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
  const { required, requiredMet, points, pointsMet } = score(question.steps, attempt);
  const open = required - requiredMet;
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
      time: work.seconds ? `${formatClock(work.seconds)} of ${step.minutes}:00` : "Not started",
      slow: work.seconds > step.minutes * 90,
    };
  });

  return {
    verdict:
      open === 0
        ? "Every required point met."
        : `${open} required ${open === 1 ? "point" : "points"} to work on.`,
    detail: `You met ${requiredMet} of ${required} required points, and ${pointsMet} of ${points} in all.`,
    steps,
    gaps,
  };
}
