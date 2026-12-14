import type { Change } from "../src/change";
import { typed, type Trace } from "./trace";

/** What the lesson says a busy document collects in 60 days. */
const MISSED = 400_000;
const SENTENCES = 100;
const SENTENCE = "This was written on a train. ";

/** Someone has a copy of the paper, and is away while others type the paper anew above it. */
export function away(trace: Trace) {
  return {
    text: trace.text,
    missed: typed(trace, MISSED),
    written: scattered(trace.text),
  };
}

/** A sentence in each of a hundred places, as one change. */
function scattered({ length }: string): Change {
  const gap = Math.floor(length / SENTENCES);
  return Array.from({ length: SENTENCES }, () => [gap, SENTENCE]).flat();
}
