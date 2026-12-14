import { compare } from "../../src/nightly";
import type { ListedCharge } from "../../src/company";
import type { Lab } from "../lab";

const PAYMENTS = Number(Bun.env.PAYMENTS ?? 2_000_000);

/** The list of one day against our payments, with three kinds of faults put in. */
export async function nightly(lab: Lab) {
  await lab.clear();
  await lab.sql`
    INSERT INTO payments (order_id, request_key, amount, currency, state, ask_at)
    SELECT n, n, 100 + n % 5000, 'USD', 'paid', now() FROM generate_series(1, ${PAYMENTS}::int) n`;
  await lab.sql`VACUUM ANALYZE payments`;
  const list: ListedCharge[] = Array.from({ length: PAYMENTS }, (_, i) => ({
    reference: String(i + 1),
    amount: 100 + ((i + 1) % 5000),
    currency: "USD",
  }));
  await lab.sql`UPDATE payments SET state = 'unknown' WHERE id <= 10`;
  list.splice(100, 20);
  for (let at = 200; at < 230; at++) list[at]!.amount += 1;
  list.push({ ...list[500]! });
  const from = performance.now();
  const { notPaidHere, notInTheList, otherAmount } = await compare(lab.sql, list, new Date(0), new Date(Date.now() + 60_000));
  return {
    payments: PAYMENTS,
    seconds: Number(((performance.now() - from) / 1000).toFixed(1)),
    putIn: { notPaidHere: 10, notInTheList: 20, otherAmount: 31 },
    found: { notPaidHere: notPaidHere.length, notInTheList: notInTheList.length, otherAmount: otherAmount.length },
  };
}
