import { sendTraffic } from "../clients";
import type { Lab } from "../lab";
import { SECONDS } from "../settings";

/** Ten players a match. Each sees their new rank, and one match in ten looks at the top ten. */
const EVENING = { update: 10, rank: 10, top: 1 };
const MATCHES = [2000, 20_000];
const WORKERS = 64;

/** One Redis on one core, at the rate of the question, at ten times that, and as fast as it goes. */
export async function traffic(lab: Lab) {
  await lab.ensureBuilt();
  const out: Record<string, object> = {};
  for (const matches of MATCHES)
    out[`${matches} matches a second`] = await sendTraffic(
      lab,
      { perSecond: matches * 21, workers: 0, seconds: SECONDS, mix: EVENING },
      matches,
    );
  out["ranks, as fast as they come"] = await sendTraffic(lab, { perSecond: 0, workers: WORKERS, seconds: SECONDS, mix: { rank: 1 } }, 1);
  out["updates, as fast as they come"] = await sendTraffic(lab, { perSecond: 0, workers: WORKERS, seconds: SECONDS, mix: { update: 1 } }, 2);
  out["a busy evening, as fast as it comes"] = await sendTraffic(lab, { perSecond: 0, workers: WORKERS, seconds: SECONDS, mix: EVENING }, 3);
  return out;
}
