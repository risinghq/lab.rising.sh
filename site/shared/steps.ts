// Shared by the question pages at build time and the practice script in the
// browser, so it must stay free of Astro and DOM imports.

export type Kind = "functional" | "non-functional" | "entities" | "api" | "design" | "deep-dive";

export interface Point {
  id: string;
  required: boolean;
  text: string;
  /** What an interviewer asks when an answer lacks the point. Every required point has one. */
  ask?: string;
  answer: string;
  concept?: string;
}

export interface Step {
  kind: Kind;
  title?: string;
  minutes: number;
  prompt: string;
  scenario?: string;
  points: Point[];
}

export const PHASES = [
  { name: "Requirements", kinds: ["functional", "non-functional"] },
  { name: "Model", kinds: ["entities", "api"] },
  { name: "Design", kinds: ["design"] },
  { name: "Deep dives", kinds: ["deep-dive"] },
] as const;

const TITLES: Partial<Record<Kind, string>> = {
  functional: "Functional requirements",
  "non-functional": "Non-functional requirements",
  entities: "Core entities",
  api: "API",
};

export function stepTitle(step: Step): string {
  return step.title ?? TITLES[step.kind] ?? step.kind;
}

export function phaseOf(step: Step): string {
  return PHASES.find((p) => (p.kinds as readonly Kind[]).includes(step.kind))!.name;
}

/**
 * Names for steps the reader has not opened. The title of a design step is one
 * of the requirements the reader has to find, so it stays out of the name.
 */
export function outlineNames(steps: Step[]): string[] {
  const seen = { design: 0, "deep-dive": 0 };
  return steps.map((step) => {
    if (step.kind === "design") return `Design ${++seen.design}`;
    if (step.kind === "deep-dive") return `Deep dive ${++seen["deep-dive"]}`;
    return stepTitle(step);
  });
}

/** The interviewer's questions about a step, one for each required point. */
export function stepQuestions(step: Step): string[] {
  return step.points.flatMap((point) => (point.required && point.ask ? [point.ask] : []));
}

/** Design and deep-dive steps take diagram edges; the others are prose only. */
export function drawsEdges(step: Step): boolean {
  return step.kind === "design" || step.kind === "deep-dive";
}

export function totalMinutes(steps: Step[]): number {
  return steps.reduce((sum, s) => sum + s.minutes, 0);
}
