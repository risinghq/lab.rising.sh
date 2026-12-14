import { sendFans } from "../fans";
import type { Lab } from "../lab";
import type { Crowd } from "../run-fans";

const CROWD = { connections: 64, seconds: 10, seatsEach: 8, among: 40, holdSeconds: 0.1 };

/** Everyone wants 8 of the same 40 seats, and a hold ends at once so that the fight goes on. */
export async function locks(lab: Lab) {
  const results: Record<string, unknown> = {};
  for (const how of ["as clicked", "in order", "skip locked"] satisfies Crowd["how"][]) {
    await lab.clear();
    results[how] = await sendFans(lab, { ...CROWD, how });
  }
  return { ...CROWD, ...results };
}
