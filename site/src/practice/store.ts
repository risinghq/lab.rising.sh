import type { Interview } from "../../shared/interview.ts";
import { isObject } from "../../shared/records.ts";
import { read, write } from "../storage.ts";
import type { Places } from "./layout.ts";

export interface StepWork {
  text: string;
  edges: string;
  ticked: string[];
  /** The reader has seen the interviewer's questions. */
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

/** Nothing is written or drawn, so the interviewer has nothing to read. */
export function isBlank({ text, edges }: StepWork): boolean {
  return !text.trim() && !edges.trim();
}

export interface Attempt {
  id: string;
  question: string;
  /** From `rubricOf`. */
  rubric: string;
  startedAt: number;
  finishedAt?: number;
  /** The last change by the reader. Absent before the first. */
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

const isStep = (step: unknown): step is StepWork =>
  isObject(step) &&
  typeof step.text === "string" &&
  typeof step.edges === "string" &&
  typeof step.seconds === "number" &&
  Array.isArray(step.ticked);

/** Another program or an old version can leave anything under the key. */
const isAttempt = (value: unknown): value is Attempt =>
  isObject(value) &&
  typeof value.id === "string" &&
  typeof value.question === "string" &&
  typeof value.startedAt === "number" &&
  typeof value.seconds === "number" &&
  Array.isArray(value.steps) &&
  value.steps.every(isStep) &&
  value.steps[value.current as number] !== undefined;

/** The reader did something in it. A run that was only opened is not worth keeping. */
export const isStarted = ({ changedAt, finishedAt, steps }: Attempt): boolean =>
  Boolean(changedAt ?? finishedAt) || !steps.every(isBlank);

export function loadAttempts(): Attempt[] {
  const all = read(KEY);
  return Array.isArray(all) ? all.filter(isAttempt).filter(isStarted) : [];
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
  write(KEY, all);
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
