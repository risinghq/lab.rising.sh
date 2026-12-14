import type { Lab } from "../lab";
import { Fleet, ORDINARY, Phones, said } from "../processes";

const SECONDS = 30;

/** The servers lose their connection to Redis again and again while people write. */
export async function missed(lab: Lab) {
  const result: Record<string, object> = {};
  for (const checksAfterBreak of [false, true]) {
    const fleet = await Fleet.start(lab, { checksAfterBreak });
    const phones = await Phones.open(lab);
    await phones.connect();
    await phones.start({ ...ORDINARY, perSecond: 2000, seconds: SECONDS, warmSeconds: 0 });
    let breaks = 0;
    for (; breaks < SECONDS / 2 - 1; breaks++) {
      await Bun.sleep(2000);
      await lab.redis.client.send("CLIENT", ["KILL", "TYPE", "pubsub"]);
    }
    const talked = said(await phones.result());
    await Bun.sleep(5000);
    result[checksAfterBreak ? "asks after a break" : "does nothing after a break"] = {
      breaks,
      ...talked,
      ...(await phones.check()),
    };
    await phones.close();
    await fleet.stop();
  }
  return result;
}
