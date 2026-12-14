import type { Lab } from "../lab";
import { Fleet, ORDINARY, Phones, said } from "../processes";

/** Half of the servers end. Their apps all go to others. */
export async function comeBack(lab: Lab) {
  return {
    "killed, apps wait up to 0.1 s": await end(lab, 100),
    "killed, apps wait up to 5 s": await end(lab, 5000),
    "killed, apps wait up to 30 s": await end(lab, 30_000),
    "ended in order, 500 apps a second": await end(lab, 30_000, true),
  };
}

async function end(lab: Lab, waitUpToMs: number, isInOrder = false) {
  const fleet = await Fleet.start(lab);
  const phones = await Phones.open(lab, { waitUpToMs });
  await phones.connect();
  await phones.start({ ...ORDINARY, seconds: 45 });
  await Bun.sleep(ORDINARY.warmSeconds * 1000);
  const half = Array.from({ length: Math.floor(fleet.size / 2) }, (_, i) => i);
  const began = performance.now();
  if (isInOrder) for (const i of half) await fleet.replace(i);
  else await Promise.all(half.map((i) => fleet.kill(i)));
  const endedAfterSeconds = Math.round((performance.now() - began) / 1000);
  await phones.result();
  await Bun.sleep(5000);
  const talked = { endedAfterSeconds, ...said(await phones.result()), ...(await phones.check()) };
  await phones.close();
  await fleet.stop();
  return talked;
}
