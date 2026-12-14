import { nextPart } from "../../src/campaign";
import { queueOf } from "../../src/messages";
import type { Lab } from "../lab";
import { pace } from "../pace";
import { ProviderServer } from "../provider";

const SECONDS = 30;
const MAILS_A_SECOND = 950;
const TURN_OFF_A_SECOND = 100;

/** Customers turn the newsletter off while it leaves. */
export async function turnedOff(lab: Lab) {
  await lab.clear();
  await lab.sql`INSERT INTO campaigns (id, content) VALUES (1, '{}')`;
  const receivers = SECONDS * MAILS_A_SECOND;
  while ((await reached(lab)) < receivers) await nextPart(lab.sql, 1);
  const provider = new ProviderServer({ slowMs: [50, 150], keepsIds: true });
  const workers = await lab.startWorkers(4, { mail: provider, text: provider }, {
    places: { mail: 100 },
    lines: [
      {
        queue: queueOf("newsletter", "mail"),
        channel: "mail",
        places: "mail",
        allowance: { key: "mail", perSecond: MAILS_A_SECOND, holds: 50, leaves: 0 },
      },
    ],
  });
  const turnedOffAt = new Map<string, number>();
  try {
    await pace(TURN_OFF_A_SECOND, SECONDS, async () => {
      const customer = 1 + Math.floor(Math.random() * receivers);
      // Every tenth customer never wanted it.
      if (customer % 10 === 0) return;
      await lab.sql`INSERT INTO choices VALUES (${customer}, 'newsletter', false) ON CONFLICT DO NOTHING`;
      const address = `customer-${customer}@mail.example`;
      if (!turnedOffAt.has(address)) turnedOffAt.set(address, Date.now());
    });
  } finally {
    await workers.stop();
    await provider.stop();
    await lab.sql`DELETE FROM choices WHERE customer % 10 <> 0`;
  }
  const arrivedAt = new Map([...provider.delivered.values()].map(({ to, at }) => [to, at]));
  const late = [...turnedOffAt].flatMap(([to, off]) => {
    const ms = (arrivedAt.get(to) ?? 0) - off;
    return ms > 0 ? [ms] : [];
  });
  const before = [...turnedOffAt].filter(([to, off]) => arrivedAt.has(to) && arrivedAt.get(to)! <= off).length;
  return {
    turnedOff: turnedOffAt.size,
    hadItAlready: before,
    notSent: turnedOffAt.size - before - late.length,
    sentAfter: late.length,
    longestAfterMs: late.length ? Math.max(...late) : 0,
  };
}

async function reached({ sql }: Lab): Promise<number> {
  const [campaign] = await sql`SELECT reached FROM campaigns WHERE id = 1`;
  return campaign.reached;
}
