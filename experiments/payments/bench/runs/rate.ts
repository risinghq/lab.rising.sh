import type { Lab } from "../lab";
import { takePayments } from "../payers";

const RATES = (Bun.env.RATES ?? "500,2000,5000,10000").split(",").map(Number);
const SECONDS = 15;
const between = { connections: 48, seconds: SECONDS, companyMs: 500, call: "between two transactions" } as const;

/** Payments with both writes, and what the check of the books costs. */
export async function rate(lab: Lab) {
  const perSecond: Record<string, object> = {};
  for (const rate of RATES) {
    await lab.clear();
    perSecond[rate] = await takePayments(lab, { ...between, perSecond: rate });
  }
  const bytes = await bytesAPayment(lab);
  const middle = RATES[1] ?? RATES[0]!;
  await lab.clear();
  await lab.sql`ALTER TABLE entries DISABLE TRIGGER even_movements`;
  const unchecked = await takePayments(lab, { ...between, perSecond: middle });
  await lab.sql`ALTER TABLE entries ENABLE TRIGGER even_movements`;
  return { perSecond, bytesAPayment: bytes, withoutTheSumCheck: { perSecond: middle, ...unchecked } };
}

async function bytesAPayment(lab: Lab) {
  const [sizes] = await lab.sql`
    SELECT (pg_total_relation_size('payments') / count(*))::int AS payment,
      (pg_total_relation_size('entries') / count(*))::int AS entries FROM payments`;
  return sizes;
}
