import type { Answer, Bank } from "./bank";
import type { Payments } from "./payments";

/** Charges the fan. No transaction is open while the bank thinks. */
export async function pay(
  payments: Payments,
  bank: Bank,
  order: number,
  amount: number,
): Promise<Answer | "over" | "unknown"> {
  const key = await payments.begin(order);
  if (!key) return "over";
  let answer: Answer;
  try {
    answer = await bank.charge(key, amount);
  } catch {
    // The money may have moved. The reconciler finds out.
    return "unknown";
  }
  await payments.settle(key, answer);
  return answer;
}

export interface Patience {
  /** Seconds without an answer before the reconciler asks the bank. */
  askAfter: number;
  /** Seconds before the seats go back on sale, whatever the bank says. */
  giveUpAfter: number;
  /** Calls to the bank at the same time. */
  atOnce: number;
}

export const PATIENCE: Patience = { askAfter: 60, giveUpAfter: 900, atOnce: 20 };

/** One round: finds out what became of the payments that nobody waits for any more, and pays back what we owe. */
export async function reconcile(payments: Payments, bank: Bank, patience = PATIENCE): Promise<void> {
  const { askAfter, giveUpAfter, atOnce } = patience;
  await each(await payments.unanswered(askAfter), atOnce, async ({ key, age }) => {
    const late = age > giveUpAfter;
    try {
      const answer = late ? await bank.cancel(key) : await bank.ask(key);
      if (answer) await payments.settle(key, answer);
    } catch {
      if (late) await payments.giveUp(key);
    }
  });
  await each(await payments.refundsOwed(), atOnce, async ({ key }) => {
    try {
      await bank.refund(key);
      await payments.refunded(key);
    } catch {
      // It stays on the list for the next round.
    }
  });
}

async function each<T>(items: T[], atOnce: number, work: (item: T) => Promise<void>): Promise<void> {
  const left = items.values();
  const worker = async () => {
    for (const item of left) await work(item);
  };
  await Promise.all(Array.from({ length: atOnce }, worker));
}
