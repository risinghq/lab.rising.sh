// Attempts live in this browser's localStorage. An account keeps a copy (account/sync.ts).

import type { Interview } from "../../shared/interview.ts";
import type { Places } from "./layout.ts";

export interface StepWork {
  text: string;
  edges: string;
  ticked: string[];
  /** The reader has seen the interviewer's questions. Runs saved before 2026-12-13 have none. */
  asked?: boolean;
  /** Absent when the reader went through the questions on their own. */
  interview?: Interview;
  checked: boolean;
  seconds: number;
  /** The last change by the reader. The clock does not count as one. */
  changedAt?: number;
}

/** The reader writes an answer, extends it for the questions, then checks it. */
export type Stage = "answer" | "questions" | "check";

export function stageOf(work: StepWork): Stage {
  if (work.checked) return "check";
  return work.asked ? "questions" : "answer";
}

export interface Attempt {
  id: string;
  question: string;
  /** From `rubricOf`. Runs saved before 2026-12-13 have none. */
  rubric?: string;
  startedAt: number;
  finishedAt?: number;
  /** The last change by the reader. Absent before the first, and in runs before 2026-12-13. */
  changedAt?: number;
  current: number;
  seconds: number;
  steps: StepWork[];
  /** Where the reader put the components. Absent while the layout is automatic. */
  places?: Places;
}

interface RubricStep {
  points: { id: string }[];
}

const KEY = "lab.attempts.v1";
const CHANGED = "attempts:change";

export function loadAttempts(): Attempt[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Attempt[]) : [];
  } catch {
    return [];
  }
}

export function saveAttempt(attempt: Attempt): void {
  const all = loadAttempts().filter((a) => a.id !== attempt.id);
  all.push(attempt);
  store(all);
}

export function deleteAttempt(id: string): void {
  store(loadAttempts().filter((a) => a.id !== id));
}

function store(all: Attempt[]): void {
  localStorage.setItem(KEY, JSON.stringify(all));
  window.dispatchEvent(new Event(CHANGED));
}

/** Calls `listener` after a change by this page, by another tab or from the account. */
export function onAttemptsChange(listener: () => void, signal?: AbortSignal): void {
  window.addEventListener(CHANGED, listener, { signal });
  const inOtherTab = ({ key }: StorageEvent) => key === KEY && listener();
  window.addEventListener("storage", inOtherTab, { signal });
}

export function attemptsFor(question: string): Attempt[] {
  return loadAttempts()
    .filter((a) => a.question === question)
    .sort((a, b) => b.startedAt - a.startedAt);
}

/** Names a version of a question: its steps, and the points in each. */
export function rubricOf(steps: RubricStep[]): string {
  return steps.map((step) => step.points.map((point) => point.id).join(",")).join("|");
}

/**
 * Answers and ticks are kept by step index, so a run only makes sense against
 * the steps it was written for.
 */
export function isCurrent(attempt: Attempt, steps: RubricStep[]): boolean {
  return attempt.rubric === rubricOf(steps);
}

export function newAttempt(question: string, steps: RubricStep[], from?: Attempt): Attempt {
  return {
    id: crypto.randomUUID(),
    question,
    rubric: rubricOf(steps),
    startedAt: Date.now(),
    current: 0,
    seconds: 0,
    steps: steps.map((_, i) => ({
      text: "",
      edges: from?.steps[i]?.edges ?? "",
      ticked: [],
      checked: false,
      seconds: 0,
    })),
    places: from?.places,
  };
}

export function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
