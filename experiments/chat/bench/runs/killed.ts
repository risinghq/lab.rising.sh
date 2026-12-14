import type { Lab } from "../lab";
import { Fleet, ORDINARY, Phones, said } from "../processes";
import { OLD_MESSAGES } from "../world";

const KILLS = 40;
const PHONES_AMONG = 16_000;

/** Servers die in the middle of their work, one after another. */
export async function killed(lab: Lab) {
  const result: Record<string, object> = {};
  for (const answersFirst of [true, false]) {
    const fleet = await Fleet.start(lab, { answersFirst });
    const phones = await Phones.open(lab, { people: PHONES_AMONG });
    await phones.connect();
    const seconds = KILLS * 1.5 + 5;
    await phones.start({ ...ORDINARY, perSecond: 2000, seconds, warmSeconds: 0 });
    for (let kill = 0; kill < KILLS; kill++) {
      await Bun.sleep(1500);
      const i = kill % fleet.size;
      await fleet.kill(i);
      await fleet.startOne(i);
    }
    await phones.result();
    // The phones send what has no answer yet, and ask for what they miss.
    await Bun.sleep(20_000);
    const talked = said(await phones.result());
    const [{ doubled }] = await lab.sql`
      SELECT count(*)::int AS doubled FROM (
        -- The text of a phone starts with the time. Other runs write one text many times.
        SELECT FROM messages WHERE number > ${OLD_MESSAGES}::int AND text ~ '^[0-9]'
        GROUP BY conversation, sender, text HAVING count(*) > 1) twice`;
    result[answersFirst ? "answers, then passes on" : "passes on, then answers"] = {
      kills: KILLS,
      ...talked,
      ...(await phones.check()),
      doubled,
    };
    await phones.close();
    await fleet.stop();
  }
  return result;
}
