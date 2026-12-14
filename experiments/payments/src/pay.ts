import type { CardCompany, Result } from "./company";
import type { Payment, Payments, Price, WaitingPayment } from "./payments";

export interface Patience {
  /** Seconds before a worker asks again about a payment that is still unknown. */
  askAgainAfter: number;
  /** Seconds that we trust the company to remember a key. Keep it below what the company promises. */
  keyLives: number;
  /** Calls to the company at the same time. */
  atOnce: number;
}

export const PATIENCE: Patience = { askAgainAfter: 60, keyLives: 20 * 3600, atOnce: 20 };

/** Charges the customer once for an order, however often this is called. */
export async function pay(
  payments: Payments,
  company: CardCompany,
  order: number,
  requestKey: string,
  price: Price,
  patience = PATIENCE,
): Promise<Payment> {
  const { payment, fresh } = await payments.start(order, requestKey, price);
  if (!fresh) return payment;
  // No transaction is open while the company thinks.
  try {
    const result = await company.charge(chargeOf(payment));
    await payments.settle(payment.id, result);
    return { ...payment, state: result };
  } catch {
    await payments.unknown(payment.id, patience.askAgainAfter);
    return { ...payment, state: "unknown" };
  }
}

/** One round of the worker. Returns how many payments and refunds it took. */
export async function settleWaiting(payments: Payments, company: CardCompany, patience = PATIENCE): Promise<number> {
  const most = patience.atOnce * 10;
  const waiting = await payments.waiting(most, patience.askAgainAfter);
  await each(waiting, patience.atOnce, async (payment) => {
    await payments.settle(payment.id, await findOut(company, payment, patience.keyLives));
  });
  const refunds = await payments.waitingRefunds(most, patience.askAgainAfter);
  await each(refunds, patience.atOnce, async ({ id, paymentId, amount }) => {
    await company.refund(`refund ${id}`, String(paymentId), amount);
    await payments.refunded(id);
  });
  return waiting.length + refunds.length;
}

/** The same call again while the key is known. After that it would be a second charge, so we only look. */
async function findOut(company: CardCompany, payment: WaitingPayment, keyLives: number): Promise<Result> {
  if (payment.age < keyLives) return company.charge(chargeOf(payment));
  return (await company.find(String(payment.id))) ?? "refused";
}

const chargeOf = ({ id, amount, currency }: Payment) => ({
  key: `payment ${id}`,
  reference: String(id),
  amount,
  currency,
});

/** Does the work for every item, a few at a time. One that fails stays on the list for a later round. */
async function each<T>(items: T[], atOnce: number, work: (item: T) => Promise<void>): Promise<void> {
  const left = items.values();
  const worker = async () => {
    for (const item of left) await work(item).catch(() => {});
  };
  await Promise.all(Array.from({ length: atOnce }, worker));
}
