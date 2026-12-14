import type { Step } from "./steps.ts";

export interface Figure {
  figure: string;
  label: string;
}

/** What a practice run needs to know about its question. */
export interface PracticeQuestion {
  id: string;
  title: string;
  brief: string;
  scale: Figure[];
  functional: string[];
  nonFunctional: string[];
  outOfScope: string[];
  minutes: number;
  steps: Step[];
  conceptTitles: Record<string, string>;
  /** The rules an AI interviewer follows, from the system-design skill. */
  interviewer: string;
}
