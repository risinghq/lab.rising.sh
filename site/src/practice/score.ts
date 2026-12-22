import type { Point } from "../../shared/steps.ts";
import type { Attempt } from "./store.ts";

/** The part of a step that scoring reads, so a list can ship it without the answers. */
export interface Scorable {
  points: Pick<Point, "id" | "required">[];
}

export interface Score {
  /** Steps whose checklist the reader has seen. The other counts are over these. */
  checked: number;
  required: number;
  requiredMet: number;
  points: number;
  pointsMet: number;
}

/** Counts ticked points over the checked steps, so a skipped step is no failure. */
export function score(steps: Scorable[], attempt: Attempt): Score {
  const s: Score = { checked: 0, required: 0, requiredMet: 0, points: 0, pointsMet: 0 };
  steps.forEach((step, i) => {
    const work = attempt.steps[i];
    if (!work?.checked) return;
    s.checked++;
    const ticked = new Set(work.ticked);
    for (const p of step.points) {
      s.points++;
      if (p.required) s.required++;
      if (!ticked.has(p.id)) continue;
      s.pointsMet++;
      if (p.required) s.requiredMet++;
    }
  });
  return s;
}

/** A checked step is met when every required point in it is ticked. */
export function stepMet(step: Scorable, ticked: string[]): boolean {
  return step.points.every((p) => !p.required || ticked.includes(p.id));
}
