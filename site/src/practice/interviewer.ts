// The interview in the browser: sends the reader's words to the Worker and
// keeps what comes back in the attempt. When the first call fails the step
// keeps its plain list of questions, so the run never needs the interviewer.

import {
  plainMove,
  type Interview,
  type InterviewReply,
  type InterviewRequest,
} from "../../shared/interview.ts";
import { session } from "./session.ts";
import { stageOf, type StepWork } from "./store.ts";

/** `waiting` and `failed` are not saved: a reload forgets a call in flight. */
type Call = "idle" | "waiting" | "failed";

const TIMEOUT_MS = 30_000;

const calls = new Map<number, Call>();

export function callOf(index: number): Call {
  return calls.get(index) ?? "idle";
}

/** The interviewer leads the step, so the plain list of questions stays closed. */
export function isInterviewing(index: number): boolean {
  const work = workOf(index);
  return stageOf(work) === "questions" && (!!work.interview || callOf(index) === "waiting");
}

/** Opens the interview on the first answer. A blank answer gets the first question unread. */
export async function startInterview(index: number): Promise<void> {
  const work = workOf(index);
  const empty: Interview = { met: [], turns: [], corrections: [] };
  if (!work.text.trim() && !work.edges.trim()) {
    keep(index, "idle", empty);
    return;
  }
  change(index, "waiting", { asked: true });
  await judge(index, empty);
}

export async function sendReply(index: number, reply: string): Promise<void> {
  const { interview } = workOf(index);
  if (!interview?.next) return;
  change(index, "waiting");
  await judge(index, { ...interview, turns: [...interview.turns, { ...interview.next, reply }] });
}

/** Gives up the point that the interviewer asks about. */
export function passPoint(index: number): void {
  const { interview } = workOf(index);
  if (!interview?.next) return;
  const turns = [...interview.turns, { ...interview.next, reply: "" }];
  keep(index, "idle", { ...interview, turns });
}

/** Opens the checklist, with the points ticked that the interviewer found. */
export function openChecklist(index: number): void {
  change(index, "idle", checklistOf(workOf(index).interview));
}

async function judge(index: number, interview: Interview): Promise<void> {
  const work = workOf(index);
  const reply = await ask({
    question: session.question.id,
    step: index,
    answer: work.text,
    edges: work.edges,
    earlier: session.attempt.steps
      .slice(0, index)
      .map((each) => each.edges.trim())
      .filter(Boolean)
      .join("\n"),
    met: interview.met.map((each) => each.id),
    turns: interview.turns,
  });
  // The reader may have opened the checklist while the call ran.
  if (work.checked) return;
  if (!reply) {
    change(index, "failed");
    return;
  }
  keep(
    index,
    "idle",
    {
      met: [...interview.met, ...reply.met],
      touched: reply.touched,
      turns: interview.turns,
      corrections: [...interview.corrections, ...(reply.correction ? [reply.correction] : [])],
    },
    reply.next,
  );
}

async function ask(request: InterviewRequest): Promise<InterviewReply | undefined> {
  try {
    const response = await fetch("/api/interview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return response.ok ? ((await response.json()) as InterviewReply) : undefined;
  } catch {
    return undefined;
  }
}

/** Saves the interview with its next question. With none left, the checklist opens. */
function keep(
  index: number,
  call: Call,
  { met, touched, turns, corrections }: Interview,
  next = plainMove(
    session.question.steps[index]!,
    met.map((each) => each.id),
    turns,
  ),
): void {
  const interview: Interview = { met, touched, turns, corrections, ...(next && { next }) };
  change(index, call, {
    asked: true,
    interview,
    ...(!next && checklistOf(interview)),
  });
}

function checklistOf(interview?: Interview): Partial<StepWork> {
  return { checked: true, ...(interview && { ticked: interview.met.map((each) => each.id) }) };
}

function change(index: number, call: Call, work: Partial<StepWork> = {}): void {
  calls.set(index, call);
  session.update(index, work);
}

function workOf(index: number): StepWork {
  return session.attempt.steps[index]!;
}
