// Asks the Worker for the arrows that the reader's answer says. Nothing is
// drawn here: the reader chooses which arrows to keep.

import { MAX_WORDS, type DrawReply, type DrawRequest, type SaidArrow } from "../../shared/draw.ts";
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
  const diagram = session.attempt.steps
    .slice(0, Number(session.view) + 1)
    .map((work) => work.edges.trim())
    .filter(Boolean)
    .join("\n");
  const request: DrawRequest = { answer, diagram };
  try {
    const response = await fetch("/api/draw", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return response.ok ? ((await response.json()) as DrawReply).arrows : undefined;
  } catch {
    return undefined;
  }
}
