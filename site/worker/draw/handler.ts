import { MAX_WORDS, type DrawRequest } from "../../shared/draw.ts";
import { LIMITS } from "../../shared/interview.ts";
import { refuse, type Env } from "../env.ts";
import { paidCall } from "../paid-call.ts";
import { arrowsBody, readArrows } from "./arrows.ts";

/** Anyone can post here, so every field has a type and a longest length. */
function isDrawRequest(value: unknown): value is DrawRequest {
  const request = value as DrawRequest | null;
  return (
    typeof request === "object" &&
    request !== null &&
    typeof request.answer === "string" &&
    request.answer.trim() !== "" &&
    request.answer.length <= MAX_WORDS &&
    typeof request.diagram === "string" &&
    request.diagram.length <= LIMITS.earlier + LIMITS.edges
  );
}

/** Reads the arrows that the sentences of an answer say. */
export function draw(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  return paidCall(request, env, ctx, (input) =>
    isDrawRequest(input)
      ? { body: arrowsBody(input), read: (message) => readArrows(input, message) }
      : refuse(400, "Not an answer that can be drawn"),
  );
}
