/** An app process with fans that hold two seats and pay, until someone kills it. */
import { SQL } from "bun";
import { pay } from "../src/checkout";
import { Payments } from "../src/payments";
import { Seats } from "../src/seats";
import { BankClient } from "./bank";
import { EVENT } from "./lab";

export interface CheckoutSettings {
  database: string;
  bank: string;
  fans: number;
  among: number;
  holdSeconds: number;
}

const settings: CheckoutSettings = JSON.parse(Bun.env.SETTINGS!);
const sql = new SQL(settings.database, { max: 16 });
const seats = new Seats(sql, settings.holdSeconds);
const payments = new Payments(sql);
const bank = new BankClient(settings.bank);
await sql`SELECT 1`;
process.send!("ready");
await Promise.all(Array.from({ length: settings.fans }, fan));

async function fan() {
  for (;;) {
    const first = 1 + 2 * Math.floor((Math.random() * settings.among) / 2);
    const hold = await seats.hold(EVENT, Math.floor(Math.random() * 2 ** 40), [first, first + 1]);
    if (hold.ok) await pay(payments, bank, hold.order, 100);
    else await Bun.sleep(20);
  }
}
