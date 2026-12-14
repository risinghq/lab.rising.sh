import type { Lab } from "../lab";
import { type, type TypingResult } from "../typing";

const PEOPLE = 100;
const KEYS_PER_SECOND = 5;

/** A hundred people type in one document, and the server waits longer and longer to collect edits. */
export async function oneDocument(lab: Lab) {
  const results: Record<string, TypingResult> = {};
  for (const tickMs of [0, 20, 50, 100]) {
    const server = await lab.startServer({ tickMs });
    try {
      results[`${tickMs}ms`] = await type(lab, server, {
        documents: 1,
        people: PEOPLE,
        typists: PEOPLE,
        perSecond: PEOPLE * KEYS_PER_SECOND,
      });
    } finally {
      await server.stop();
    }
    console.log(`  ${tickMs} ms ${JSON.stringify(results[`${tickMs}ms`])}`);
  }
  return results;
}
