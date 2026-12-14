import { LIMITS, type InterviewRequest, type Turn } from "../../shared/interview.ts";

const isText = (value: unknown, limit: number): value is string =>
  typeof value === "string" && value.length <= limit;

function isTurn(value: unknown): value is Turn {
  const turn = value as Turn | null;
  return (
    typeof turn === "object" &&
    turn !== null &&
    isText(turn.point, LIMITS.id) &&
    (turn.level === "question" || turn.level === "hint") &&
    isText(turn.say, LIMITS.say) &&
    isText(turn.reply, LIMITS.reply)
  );
}

/** Anyone can post to the interviewer, so every field has a type and a longest length. */
export function isInterviewRequest(value: unknown): value is InterviewRequest {
  const request = value as InterviewRequest | null;
  return (
    typeof request === "object" &&
    request !== null &&
    typeof request.question === "string" &&
    /^[a-z0-9-]{1,60}$/.test(request.question) &&
    Number.isInteger(request.step) &&
    request.step >= 0 &&
    isText(request.answer, LIMITS.answer) &&
    isText(request.edges, LIMITS.edges) &&
    isText(request.earlier, LIMITS.earlier) &&
    Array.isArray(request.met) &&
    request.met.length <= LIMITS.met &&
    request.met.every((id) => isText(id, LIMITS.id)) &&
    Array.isArray(request.turns) &&
    request.turns.length <= LIMITS.turns &&
    request.turns.every(isTurn)
  );
}
