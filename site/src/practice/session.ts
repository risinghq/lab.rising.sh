import { problemPage } from "../../shared/addresses.ts";
import type { PracticeQuestion } from "../../shared/question.ts";
import { stamp } from "../../shared/records.ts";
import { mergeAttempts } from "../account/records.ts";
import type { Places } from "./layout.ts";
import {
  attemptsFor,
  isBlank,
  isCurrent,
  isStarted,
  loadAttempts,
  newAttempt,
  onAttemptsChange,
  saveAttempt,
  type Attempt,
  type StepWork,
} from "./store.ts";

/** A step by index, or the results of the run. */
export type View = number | "results";

/**
 * One attempt at a question: the only writer of its answers and of the view on
 * screen. Each component of the practice page subscribes and draws itself.
 */
class Session {
  readonly question: PracticeQuestion;
  readonly attempt: Attempt;
  view: View;
  /** A run with no answer yet opens on the problem alone, where the screen has room for one thing. */
  readingBrief: boolean;
  #listeners: (() => void)[] = [];
  #deleted = false;
  /** The address holds the id of the attempt. */
  #isNamed = false;

  constructor(question: PracticeQuestion, attempt: Attempt) {
    this.question = question;
    this.attempt = attempt;
    this.view = attempt.finishedAt ? "results" : attempt.current;
    this.readingBrief =
      this.view === 0 && attempt.steps.every((step) => isBlank(step) && !step.asked);
    onAttemptsChange(() => this.#takeIn());
  }

  /** Calls `draw` now and after every change. */
  subscribe(draw: () => void): void {
    this.#listeners.push(draw);
    draw();
  }

  update(index: number, change: Partial<StepWork>): void {
    this.readingBrief = false;
    const step = this.attempt.steps[index]!;
    Object.assign(step, change, { changedAt: stamp(step.changedAt) });
    this.#commit();
  }

  /** Keeps where the components stand, or goes back to the automatic layout. */
  place(places: Places | undefined): void {
    this.attempt.places = places;
    this.#commit();
  }

  go(view: View): void {
    this.view = view;
    this.readingBrief = false;
    if (typeof view === "number") this.attempt.current = view;
    this.#commit();
  }

  finish(): void {
    this.attempt.finishedAt ??= Date.now();
    this.go("results");
  }

  /** Counts one second on the open step. A finished run keeps its times. */
  addSecond(): void {
    if (this.attempt.finishedAt || typeof this.view !== "number") return;
    this.attempt.seconds++;
    this.attempt.steps[this.view]!.seconds++;
  }

  save(): void {
    if (this.#deleted || !isStarted(this.attempt)) return;
    saveAttempt(this.attempt);
    if (this.#isNamed) return;
    this.#isNamed = true;
    // A reload must reopen this attempt, not start another.
    history.replaceState(null, "", `?attempt=${this.attempt.id}`);
  }

  #commit(): void {
    this.attempt.changedAt = stamp(this.attempt.changedAt);
    this.save();
    this.#draw();
  }

  /** Takes in what the reader did to this attempt in another tab or on another device. */
  #takeIn(): void {
    if (!isStarted(this.attempt)) return;
    const stored = loadAttempts().find(({ id }) => id === this.attempt.id);
    if (!stored) return this.#leave();
    const merged = mergeAttempts(this.attempt, stored);
    if (!merged) return;
    // Components hold on to the steps, so each one changes in place.
    const { steps } = this.attempt;
    steps.forEach((step, i) => become(step, merged.steps[i]!));
    become(this.attempt, { ...merged, steps });
    this.#draw();
  }

  /** The reader deleted this run elsewhere, so saving it again would bring it back. */
  #leave(): void {
    this.#deleted = true;
    location.replace(problemPage(this.question.id));
  }

  #draw(): void {
    for (const draw of this.#listeners) draw();
  }
}

/** Gives `target` the fields of `source`, and no others. */
function become<T extends object>(target: T, source: T): void {
  for (const key of Object.keys(target) as (keyof T)[]) {
    if (!(key in source)) delete target[key];
  }
  Object.assign(target, source);
}

// ?attempt=ID opens that attempt, ?new starts fresh, ?from=ID starts fresh
// with that attempt's diagram, and no parameter resumes the open attempt. An
// attempt at an earlier version of the question counts as not found.
function pickAttempt(question: PracticeQuestion): Attempt {
  const params = new URLSearchParams(location.search);
  const attempts = attemptsFor(question.id).filter((a) => isCurrent(a, question.steps));
  const find = (id: string | null) => attempts.find((attempt) => attempt.id === id);
  const fresh = (from?: Attempt) => newAttempt(question.id, question.steps, from);

  const named = find(params.get("attempt"));
  if (named) return named;
  if (params.has("from")) return fresh(find(params.get("from")));
  if (params.has("new")) return fresh();
  return attempts.find((attempt) => !attempt.finishedAt) ?? fresh();
}

function openSession(): Session {
  const question: PracticeQuestion = JSON.parse(document.getElementById("question")!.textContent!);
  const session = new Session(question, pickAttempt(question));
  session.save();
  return session;
}

export const session = openSession();
