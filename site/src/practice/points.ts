// Asks the Worker to work what the reader said into their answer.

import type { PointsReply, PointsRequest } from "../../shared/points.ts";

const TIMEOUT_MS = 15_000;

/** What a dictation wrote: the text before it, and the words after that. */
export interface Spoken {
  before: string;
  words: string;
}

/** The answer in short points, or undefined when the exact words should stay. */
export async function writePoints({ before, words }: Spoken): Promise<string | undefined> {
  const request: PointsRequest = { answer: before, speech: words };
  try {
    const response = await fetch("/api/points", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return response.ok ? ((await response.json()) as PointsReply).answer : undefined;
  } catch {
    return undefined;
  }
}
