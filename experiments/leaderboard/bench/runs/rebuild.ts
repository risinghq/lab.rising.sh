import type { Lab } from "../lab";

/** Redis has lost the board. How long until it is back, and how much memory it takes. */
export async function rebuild(lab: Lab) {
  await lab.ensureFilled();
  await lab.redis.crash();
  await lab.redis.run();
  return lab.build();
}
