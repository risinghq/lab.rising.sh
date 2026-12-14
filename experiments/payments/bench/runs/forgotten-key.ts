import { pay, settleWaiting } from "../../src/pay";
import { Payments } from "../../src/payments";
import { CompanyClient, CompanyServer } from "../company";
import type { Lab } from "../lab";

const PAYMENTS = 500;
const KEY_LIVES_MS = 1000;
const price = { amount: 100, currency: "USD" };

/** Every answer is lost, and the worker comes when the company has forgotten the keys. */
export async function forgottenKey(lab: Lab) {
  return {
    payments: PAYMENTS,
    chargedTwice: {
      "the same key again": await chargedTwice(lab, (payments, client) =>
        settleWaiting(payments, client, { askAgainAfter: 60, keyLives: Infinity, atOnce: 20 }),
      ),
      "ask by our own id": await chargedTwice(lab, (payments, client) =>
        settleWaiting(payments, client, { askAgainAfter: 60, keyLives: KEY_LIVES_MS / 1000, atOnce: 20 }),
      ),
      "call it refused, and the customer pays again": await chargedTwice(lab, async (payments, client) => {
        await lab.sql`UPDATE payments SET state = 'refused'`;
        await orders((order) => pay(payments, client, order, `again ${order}`, price));
      }),
    },
  };
}

async function chargedTwice(lab: Lab, later: (payments: Payments, client: CompanyClient) => Promise<unknown>) {
  await lab.clear();
  const company = new CompanyServer({ slowMs: [1, 5], lost: 1, keyLivesMs: KEY_LIVES_MS });
  const client = new CompanyClient(company.url);
  const payments = new Payments(lab.sql);
  try {
    await orders((order) =>
      pay(payments, client, order, `first ${order}`, price, { askAgainAfter: 0, keyLives: 0, atOnce: 1 }),
    );
    await Bun.sleep(KEY_LIVES_MS * 1.5);
    company.mood = { ...company.mood, lost: 0 };
    while ((await later(payments, client)) as number);
    const order = new Map<string, number>();
    const rows = await lab.sql`SELECT id::text, order_id::int AS of FROM payments`;
    const orderOf = new Map<string, number>(rows.map(({ id, of }: { id: string; of: number }) => [id, of]));
    for (const { reference } of company.charged) {
      const key = String(orderOf.get(reference));
      order.set(key, (order.get(key) ?? 0) + 1);
    }
    return [...order.values()].filter((times) => times > 1).length;
  } finally {
    await company.stop();
  }
}

async function orders(work: (order: number) => Promise<unknown>) {
  for (let from = 0; from < PAYMENTS; from += 20)
    await Promise.all(Array.from({ length: 20 }, (_, i) => work(from + i + 1)));
}
