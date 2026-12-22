import { MAX_COMMAND, type EditRequest } from "../../shared/edits.ts";
import { LIMITS } from "../../shared/interview.ts";
import { refuse, type Env } from "../env.ts";
import { paidCall } from "../paid-call.ts";
import { editsBody, readEdits } from "./edits.ts";

/** Anyone can post here, so every field has a type and a longest length. */
function isEditRequest(value: unknown): value is EditRequest {
  const request = value as EditRequest | null;
  return (
    typeof request === "object" &&
    request !== null &&
    typeof request.command === "string" &&
    request.command.trim() !== "" &&
    request.command.length <= MAX_COMMAND &&
    typeof request.diagram === "string" &&
    request.diagram.length <= LIMITS.earlier + LIMITS.edges
  );
}

/** Turns a command in words into edits of the diagram. */
export function edit(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  return paidCall(request, env, ctx, (input) =>
    isEditRequest(input)
      ? { body: editsBody(input), read: (message) => readEdits(input, message) }
      : refuse(400, "Not a change to a diagram"),
  );
}
