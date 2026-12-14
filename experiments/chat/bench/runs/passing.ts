import { WAYS } from "../../src/passing";
import type { Lab } from "../lab";
import { Fleet, ORDINARY, Phones, talkOn } from "../processes";
import { type Kind, KIND_NAMES } from "../world";

const RATES = (Bun.env.RATES ?? "400,2000,5000,10000").split(",").map(Number);

/** How fast a message reaches the others, and what it costs, for both ways to find them. */
export async function passing(lab: Lab) {
  const result: Record<string, object> = {};
  for (const way of WAYS) {
    const fleet = await Fleet.start(lab, { way });
    const phones = await Phones.open(lab);
    await phones.connect();
    const rates: Record<string, object> = {};
    for (const perSecond of RATES) {
      rates[`${perSecond} a second`] = await talkOn(lab, fleet, phones, { ...ORDINARY, perSecond });
      await Bun.sleep(3000);
    }
    const alone: Record<string, object> = {};
    for (const kind of KIND_NAMES) {
      const perSecond = kind === "bigGroup" ? 100 : 1000;
      const talk = { ...ORDINARY, perSecond, shares: only(kind) };
      alone[kind] = await talkOn(lab, fleet, phones, talk);
      await Bun.sleep(3000);
    }
    result[way] = { rates, alone };
    await phones.close();
    await fleet.stop();
  }
  return result;
}

const only = (kind: Kind) => ({ pair: 0, group: 0, bigGroup: 0, [kind]: 100 });
