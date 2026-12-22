import type { PracticeQuestion } from "../../shared/question.ts";
import { questionFile } from "../../shared/addresses.ts";
import { refuse, type Env } from "../env.ts";
import { paidCall } from "../paid-call.ts";
import { judgeBody, readJudgement } from "./judge.ts";
import { isInterviewRequest } from "./request.ts";

/** Reads an answer or a reply, and gives the interviewer's next line. */
export function interview(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  return paidCall(request, env, ctx, async (input, origin) => {
    if (!isInterviewRequest(input)) return refuse(400, "Not an answer the interviewer can read");
    const file = await env.ASSETS.fetch(`${origin}${questionFile(input.question)}`);
    const question = file.ok ? await file.json<PracticeQuestion>() : undefined;
    const step = question?.steps[input.step];
    if (!question || !step) return refuse(404, "No such step");
    return {
      body: judgeBody(question, input),
      read: (message) => readJudgement(step, input, message),
    };
  });
}
