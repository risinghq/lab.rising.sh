/** A shop with customers who press twice, its own worker, and the address for events. Someone kills it. */
import { SQL } from "bun";
import { applyEvents, receive } from "../src/events";
import { pay, settleWaiting, type Patience } from "../src/pay";
import { Payments } from "../src/payments";
import { CompanyClient, SECRET } from "./company";

export interface ShopSettings {
  database: string;
  company: string;
  port: number;
  customers: number;
  /** A customer's mean wait before the next order. Without it they order faster when every call fails at once. */
  pauseMs: number;
  askAfter: number;
  patience: Patience;
}

const settings: ShopSettings = JSON.parse(Bun.env.SETTINGS!);
const { patience } = settings;
const sql = new SQL(settings.database, { max: 16 });
const payments = new Payments(sql, settings.askAfter);
const company = new CompanyClient(settings.company);
await sql`SELECT 1`;
Bun.serve({ port: settings.port, hostname: "127.0.0.1", reusePort: true, fetch: (request) => receive(sql, SECRET, request) });
process.send!("ready");
void forever(200, () => applyEvents(sql, payments, 200));
void forever(500, () => settleWaiting(payments, company, patience));
await Promise.all(Array.from({ length: settings.customers }, customer));

async function customer() {
  for (;;) {
    await Bun.sleep(Math.random() * 2 * settings.pauseMs);
    const order = Math.floor(Math.random() * 2 ** 40);
    const price = { amount: 100 + Math.floor(Math.random() * 10_000), currency: "USD" };
    const press = () => pay(payments, company, order, crypto.randomUUID(), price, patience);
    const presses = await Promise.all(Math.random() < 0.3 ? [press(), press()] : [press()]);
    let payment = presses.find(({ state }) => state !== "started") ?? presses[0]!;
    // A refused card is tried again with another one.
    if (payment.state === "refused") payment = await press();
    if (payment.state !== "paid" || Math.random() > 0.2) continue;
    // Two people of the shop return most of the money at the same moment.
    const most = Math.ceil(payment.amount * 0.6);
    await Promise.all([1, 2].map(() => payments.refund(payment.id, crypto.randomUUID(), most)));
  }
}

async function forever(pauseMs: number, work: () => Promise<unknown>) {
  for (;;) {
    await work();
    await Bun.sleep(pauseMs);
  }
}
