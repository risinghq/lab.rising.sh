import type { Lab } from "../lab";
import { Fleet, ORDINARY, Phones, talkOn } from "../processes";

const TALK = {
  ...ORDINARY,
  perSecond: 20,
  shares: { pair: 0, group: 0, bigGroup: 100 },
  readsWithinMs: 5000,
};

/** Everybody in groups of 500 reads, and each reading is news for 499 others. */
export async function receipts(lab: Lab) {
  const result: Record<string, object> = {};
  for (const receiptsEveryMs of [0, 2000]) {
    const fleet = await Fleet.start(lab, { receiptsEveryMs });
    const phones = await Phones.open(lab);
    await phones.connect();
    const before = await updates(lab);
    const talked = await talkOn(lab, fleet, phones, TALK);
    await Bun.sleep(5000);
    result[receiptsEveryMs ? `every ${receiptsEveryMs} ms` : "each at once"] = {
      ...talked,
      rowsWritten: (await updates(lab)) - before,
    };
    await phones.close();
    await fleet.stop();
  }
  return result;
}

async function updates({ sql }: Lab): Promise<number> {
  const [row] = await sql`
    SELECT n_tup_upd::int AS rows FROM pg_stat_user_tables WHERE relname = 'members'`;
  return row.rows;
}
