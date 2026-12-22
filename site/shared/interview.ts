// The interview about one step. The page and the Worker share it, so it must
// stay free of Astro, DOM and Worker imports.

import type { Point, Step } from "./steps.ts";

/** A point gets one question, then one hint. After that it is missed. */
export type Level = "question" | "hint";

export interface Turn {
  point: string;
  level: Level;
  /** What the interviewer said. */
  say: string;
  /** Empty when the reader gave the point up. */
  reply: string;
}

/** A point that the reader's words meet, with those words. */
export interface Met {
  id: string;
  quote: string;
}

/** A point that the reader's words touch but do not meet yet. */
export interface Touched extends Met {
  /** What the words leave open, without naming what fills it. */
  lacks: string;
}

export interface InterviewRequest {
  question: string;
  step: number;
  answer: string;
  edges: string;
  /** Diagrams of the earlier steps. */
  earlier: string;
  /** Points met so far. They are not judged again. */
  met: string[];
  turns: Turn[];
}

export interface Move {
  point: string;
  level: Level;
  say: string;
}

/** What a step keeps of its interview. Set once the first call succeeds. */
export interface Interview {
  met: Met[];
  /** Absent in a run that was saved before the interviewer returned them. */
  touched?: Touched[];
  turns: Turn[];
  corrections: string[];
  /** The open question. Absent when the interview is over. */
  next?: Move;
}

export interface InterviewReply {
  met: Met[];
  touched: Touched[];
  /**
   * A wrong fact in the newest words, with a case that breaks it, or empty. It
   * can give a point away, so the page shows it when the step has ended.
   */
  correction: string;
  /** What to ask now. Absent when every required point is settled. */
  next?: Move;
}

/** The longest text and lists that the interviewer reads. Texts are in characters. */
export const LIMITS = {
  answer: 4000,
  edges: 2000,
  earlier: 4000,
  reply: 1500,
  say: 1000,
  id: 60,
  met: 12,
  turns: 16,
};

function isMissed(point: Point, turns: Turn[]): boolean {
  const about = turns.filter((turn) => turn.point === point.id);
  return about.length >= 2 || about.some((turn) => turn.reply === "");
}

/** The level at which a point is asked next, or undefined when it is closed. */
export function levelOf(point: Point, turns: Turn[]): Level | undefined {
  if (!point.required || isMissed(point, turns)) return undefined;
  return turns.some((turn) => turn.point === point.id) ? "hint" : "question";
}

/** The first required point that is still open. */
export function nextPoint(
  step: Step,
  met: string[],
  turns: Turn[],
): { point: Point; level: Level } | undefined {
  for (const point of step.points) {
    const level = met.includes(point.id) ? undefined : levelOf(point, turns);
    if (level) return { point, level };
  }
  return undefined;
}

/** How many of the required points the reader's words meet. */
export function progressOf(step: Step, met: Met[]): { covered: number; total: number } {
  const required = step.points.filter((point) => point.required);
  const covered = required.filter((point) => met.some((each) => each.id === point.id));
  return { covered: covered.length, total: required.length };
}

/** The turn that the open question builds on: the first try at the same point. */
export function turnBefore({ turns, next }: Interview): Turn | undefined {
  const last = turns.at(-1);
  return next && last?.point === next.point ? last : undefined;
}

/** The move that needs no model: the question written for the first open point. */
export function plainMove(step: Step, met: string[], turns: Turn[]): Move | undefined {
  const next = nextPoint(step, met, turns);
  return (
    next && { point: next.point.id, level: next.level, say: next.point.ask ?? next.point.text }
  );
}
