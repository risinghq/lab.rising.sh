import { LIMITS } from "../../shared/interview.ts";
import type { PointsRequest } from "../../shared/points.ts";
import { refuse, type Env } from "../env.ts";
import { paidCall } from "../paid-call.ts";
import { pointsBody, readPoints } from "./points.ts";

/** Anyone can post here, so every field has a type and a longest length. */
function isPointsRequest(value: unknown): value is PointsRequest {
  const request = value as PointsRequest | null;
  return (
    typeof request === "object" &&
    request !== null &&
    typeof request.answer === "string" &&
    request.answer.length <= LIMITS.answer &&
    typeof request.speech === "string" &&
    request.speech.trim() !== "" &&
    request.speech.length <= LIMITS.answer
  );
}

/** Works what the reader said into their answer as short points. */
export function points(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  return paidCall(request, env, ctx, (input) =>
    isPointsRequest(input)
      ? { body: pointsBody(input), read: (message) => readPoints(input, message) }
      : refuse(400, "Not speech that can become points"),
  );
}
