import { type Capacity, capacity } from "@lab/bench-kit/capacity";
import type { Lab } from "../lab";
import { type, type TypingResult } from "../typing";

const PEOPLE = 3;

/** How many key presses a second one server process takes, with few and with many people connected. */
export const manyDocuments = (lab: Lab) => lab.diskAndMemory(capacities);

async function capacities(lab: Lab) {
  const results: Record<string, Capacity<TypingResult>> = {};
  for (const documents of [1000, 16_000]) {
    console.log(`  ${documents * PEOPLE} people`);
    results[`${documents * PEOPLE}people`] = await capacity(
      async (perSecond) => {
        const server = await lab.startServer();
        try {
          return await type(lab, server, {
            documents,
            people: PEOPLE,
            typists: PEOPLE,
            perSecond,
          });
        } finally {
          await server.stop();
        }
      },
    );
  }
  return results;
}
