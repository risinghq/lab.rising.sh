import { sendFans } from "../fans";
import { EVENT, type Lab } from "../lab";

const FANS_A_SECOND = (Bun.env.FANS ?? "400,2000,5000,17000").split(",").map(Number);

/** Fans arrive at a fixed rate and pick two open seats from a map that is up to a second old. */
export async function crowd(lab: Lab) {
  const results = [];
  for (const perSecond of FANS_A_SECOND) {
    await lab.clear();
    const result = await sendFans(lab, { perSecond, connections: 128, seconds: 20, seatsEach: 2, useMap: true });
    const [{ seats }] = await lab.sql`SELECT count(*)::int AS seats FROM seats WHERE event_id = ${EVENT} AND state = 'held'`;
    results.push({ perSecond, ...result, seatsHeld: seats, soldTwice: await lab.soldTwice() });
  }
  return results;
}
