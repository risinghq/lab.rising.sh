import type { SQL } from "bun";
import type { ListedCharge } from "./company";

export interface Differences {
  /** The company charged them, and we do not say "paid". */
  notPaidHere: { reference: string; state: string | null }[];
  /** We say "paid", and the company's list does not have them. */
  notInTheList: { id: number }[];
  /** The company charged more than once, or another amount. */
  otherAmount: { id: number; ours: number; theirs: number }[];
}

const LINES_AT_ONCE = 20_000;

/** Compares the company's list with the payments that started between two moments. */
export function compare(sql: SQL, list: ListedCharge[], from: Date, to: Date): Promise<Differences> {
  return sql.begin(async (tx) => {
    await tx`CREATE TEMP TABLE listed (reference bigint, amount bigint, currency char(3)) ON COMMIT DROP`;
    for (let at = 0; at < list.length; at += LINES_AT_ONCE) {
      const lines = list.slice(at, at + LINES_AT_ONCE);
      await tx`
        INSERT INTO listed SELECT * FROM unnest(
          ${tx.array(lines.map(({ reference }) => reference), "BIGINT")},
          ${tx.array(lines.map(({ amount }) => amount), "BIGINT")},
          ${tx.array(lines.map(({ currency }) => currency), "TEXT")})`;
    }
    await tx`
      CREATE TEMP TABLE charged ON COMMIT DROP AS
      SELECT reference, currency, sum(amount) AS amount FROM listed GROUP BY reference, currency`;
    await tx`ANALYZE charged`;
    const notPaidHere = await tx`
      SELECT reference::text, state FROM charged LEFT JOIN payments ON id = reference
      WHERE state IS DISTINCT FROM 'paid'`;
    const notInTheList = await tx`
      SELECT id::int FROM payments LEFT JOIN charged ON reference = id
      WHERE state = 'paid' AND started_at >= ${from} AND started_at < ${to} AND reference IS NULL`;
    const otherAmount = await tx`
      SELECT id::int, payments.amount::int AS ours, charged.amount::int AS theirs FROM charged JOIN payments ON id = reference
      WHERE state = 'paid' AND (payments.amount <> charged.amount OR payments.currency <> charged.currency)`;
    return { notPaidHere: [...notPaidHere], notInTheList: [...notInTheList], otherAmount: [...otherAmount] };
  });
}
