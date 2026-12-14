import { FINAL } from "../designs";
import type { Lab } from "../lab";
import { probe, type ProbeResult } from "../probe";
import { requestsPerSecond } from "../traffic";

/** The same million people on more and more open connections. */
export async function connections(lab: Lab) {
  const results: Record<number, ProbeResult> = {};
  for (const count of [1000, 10_000, 100_000, 1_000_000]) {
    results[count] = await probe(lab, FINAL, {
      perSecond: requestsPerSecond(1_000_000),
      connections: count,
    });
    console.log(`  ${count} ${JSON.stringify(results[count])}`);
  }
  return results;
}
