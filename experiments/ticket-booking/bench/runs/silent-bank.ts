import { Servers } from "@lab/bench-kit/servers";
import { reconcile, type Patience } from "../../src/checkout";
import { Payments } from "../../src/payments";
import { Seats } from "../../src/seats";
import { BankClient, BankServer } from "../bank";
import { EVENT, type Lab } from "../lab";
import type { CheckoutSettings } from "../run-checkout";

const APPS = 4;
const SECONDS = 40;
const AWAY = { from: 12, to: 28 };
/** A minute and a quarter of an hour, made shorter. */
const PATIENCE: Patience = { askAfter: 3, giveUpAfter: 10, atOnce: 20 };
const SEATS_ON_SALE = 20_000;

/** Kills app processes while fans pay, loses answers, and takes the bank away for a while. */
async function everythingFails(lab: Lab) {
  await lab.clear();
  const bank = new BankServer({ slowMs: [50, 400], lost: 0.05, refused: 0.1 });
  const payments = new Payments(lab.sql);
  const seats = new Seats(lab.sql);
  const client = new BankClient(bank.url);
  const settings: CheckoutSettings = { database: lab.url, bank: bank.url, fans: 40, among: SEATS_ON_SALE, holdSeconds: 5 };
  const start = () =>
    Servers.start({ main: new URL("../run-checkout.ts", import.meta.url), processes: 1, cpus: lab.cpus.app, settings });
  const apps = await Promise.all(Array.from({ length: APPS }, start));
  const round = async () => {
    await reconcile(payments, client, PATIENCE);
    await seats.sweep();
  };
  let killed = 0;
  let mostUnanswered = 0;
  const from = performance.now();
  const seconds = () => (performance.now() - from) / 1000;
  let selling = true;
  const reconciler = (async () => {
    while (selling) {
      await round();
      await Bun.sleep(1000);
    }
  })();
  try {
    while (seconds() < SECONDS) {
      bank.away = seconds() > AWAY.from && seconds() < AWAY.to;
      const at = killed++ % APPS;
      await apps[at]!.stop();
      apps[at] = await start();
      mostUnanswered = Math.max(mostUnanswered, (await payments.unanswered(0)).length);
      await Bun.sleep(400);
    }
  } finally {
    selling = false;
    for (const app of apps) await app.stop();
    await reconciler;
  }
  const open = (await payments.unanswered(0)).length;
  const closedFrom = performance.now();
  while ((await payments.unanswered(0)).length || (await payments.refundsOwed()).length) {
    await round();
    await Bun.sleep(500);
  }
  const settledAfterSeconds = Number(((performance.now() - closedFrom) / 1000).toFixed(1));
  await Bun.sleep(5000);
  await seats.sweep();
  await bank.stop();
  return { seconds: SECONDS, bankAwaySeconds: AWAY.to - AWAY.from, appsKilled: killed, mostUnanswered, openAtTheEnd: open, settledAfterSeconds, ...(await compare(lab, bank)) };
}

/** Our books against the bank's. */
async function compare(lab: Lab, bank: BankServer) {
  const rows: { key: string; state: string }[] =
    await lab.sql`SELECT key, state FROM payments JOIN orders ON orders.id = order_id`;
  const count = { payments: rows.length, sold: 0, refunded: 0, refused: 0, paidWithoutSeats: 0, seatsWithoutPay: 0 };
  for (const { key, state } of rows) {
    const charge = bank.charges.get(key);
    const paid = charge?.answer === "yes" && !charge.refunds;
    if (charge?.answer === "no") count.refused++;
    if (charge?.refunds) count.refunded++;
    if (paid && state === "sold") count.sold++;
    if (paid && state !== "sold") count.paidWithoutSeats++;
    if (!paid && state === "sold") count.seatsWithoutPay++;
  }
  const [{ stuck }] = await lab.sql`SELECT count(*)::int AS stuck FROM seats WHERE event_id = ${EVENT} AND state = 'paying'`;
  return { ...count, chargesWeDoNotKnow: [...bank.charges.keys()].length - rows.filter(({ key }) => bank.charges.has(key)).length, seatsStuck: stuck, soldTwice: await lab.soldTwice() };
}

const BACKLOG = 2000;

/** How long one round takes after an outage, with a bank that needs 200 ms for an answer. */
async function backlog(lab: Lab) {
  const results: Record<string, number> = {};
  for (const atOnce of [1, 20, 100]) {
    await lab.clear();
    const payments = new Payments(lab.sql);
    const seats = new Seats(lab.sql);
    const bank = new BankServer({ slowMs: [200, 200] });
    const number = atOnce === 1 ? BACKLOG / 20 : BACKLOG;
    await Promise.all(
      Array.from({ length: number }, async (_, i) => {
        const hold = await seats.hold(EVENT, i + 1, [i * 2 + 1, i * 2 + 2]);
        if (!hold.ok) throw new Error("The seats were not open");
        const key = await payments.begin(hold.order);
        bank.charges.set(key!, { answer: "yes", refunds: 0 });
      }),
    );
    const from = performance.now();
    await reconcile(payments, new BankClient(bank.url), { askAfter: 0, giveUpAfter: 900, atOnce });
    results[`${atOnce} at once`] = Math.round(number / ((performance.now() - from) / 1000));
    if ((await payments.unanswered(0)).length) throw new Error("A payment stayed open");
    await bank.stop();
  }
  return { bankMs: 200, settledPerSecond: results };
}

export async function silentBank(lab: Lab) {
  return { everythingFails: await everythingFails(lab), backlog: await backlog(lab) };
}
