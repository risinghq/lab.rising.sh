// Asks the Worker what the reader's words mean for the diagram: the arrows in an
// answer, or the changes in a command. Nothing is drawn here.

import { MAX_WORDS, type DrawReply, type DrawRequest, type SaidArrow } from "../../shared/draw.ts";
import type { DiagramEdit, EditReply, EditRequest } from "../../shared/edits.ts";
import { session } from "./session.ts";

const TIMEOUT_MS = 30_000;

/** The reader's words on the open step: the answer, then what they told the interviewer. */
export function wordsOfStep(): string {
  if (session.view === "results") return "";
  const { text, interview } = session.attempt.steps[session.view]!;
  const replies = interview?.turns.map((turn) => turn.reply) ?? [];
  return [text, ...replies].join("\n\n").trim().slice(0, MAX_WORDS);
}

/** The arrows in the words, or undefined when the call failed. */
export async function readArrows(answer: string): Promise<SaidArrow[] | undefined> {
  const request: DrawRequest = { answer, diagram: diagramSoFar() };
  return (await post<DrawReply>("/api/draw", request))?.arrows;
}

/** The changes that the command asks for, or undefined when the call failed. */
export async function readEdits(command: string): Promise<DiagramEdit[] | undefined> {
  const request: EditRequest = { command, diagram: diagramSoFar() };
  return (await post<EditReply>("/api/edit", request))?.edits;
}

/** The open step's diagram with the steps it adds to. */
function diagramSoFar(): string {
  return session.attempt.steps
    .slice(0, Number(session.view) + 1)
    .map((work) => work.edges.trim())
    .filter(Boolean)
    .join("\n");
}

async function post<Reply>(route: string, request: object): Promise<Reply | undefined> {
  try {
    const response = await fetch(route, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return response.ok ? ((await response.json()) as Reply) : undefined;
  } catch {
    return undefined;
  }
}
