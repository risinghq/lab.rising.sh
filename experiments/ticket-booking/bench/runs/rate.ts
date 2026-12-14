import { sendFans } from "../fans";
import type { Lab } from "../lab";

/** Holds of two seats, one after the other on each connection. A hold ends at once, so seats never run out. */
export async function rate(lab: Lab) {
  const results = [];
  for (const connections of [8, 32, 64, 128]) {
    await lab.clear();
    results.push({ connections, ...(await sendFans(lab, { connections, seconds: 10, seatsEach: 2, holdSeconds: 0.01 })) });
  }
  return results;
}
