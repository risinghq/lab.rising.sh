/** A process that takes payments at a fixed rate, with a card company that only waits. */
import { Histogram } from "@lab/bench-kit/histogram";
import { SQL } from "bun";
import { Payments } from "../src/payments";

export interface Payers {
  url: string;
  connections: number;
  seconds: number;
  perSecond: number;
  companyMs: number;
  /** Where the call to the company happens. */
  call: "between two transactions" | "inside one transaction";
}

export interface PayersSettings extends Payers {
  number: number;
}

export interface PayersResult {
  /** Time of a payment without the wait for the company. */
  own: number[];
  paid: number;
  unanswered: number;
  errors: number;
}

const LAST_ANSWERS_MS = 10_000;
const settings: PayersSettings = JSON.parse(Bun.env.SETTINGS!);
const sql = new SQL(settings.url, { max: settings.connections });
const payments = new Payments(sql);
const own = new Histogram();
const price = { amount: 4000, currency: "USD" };
let order = settings.number * 100_000_000;
let open = 0;
let errors = 0;

await Promise.all(Array.from({ length: settings.connections }, () => sql`SELECT pg_sleep(0.05)`));
const started = new Promise<number>((resolve) => process.once("message", resolve));
process.send!("ready");
const startAt = await started;
const elapsedMs = () => performance.timeOrigin + performance.now() - startAt;
const endMs = settings.seconds * 1000;
while (elapsedMs() < 0) await Bun.sleep(1);

for (let sent = 0; elapsedMs() < endMs; await nextTurn())
  for (; (sent * 1000) / settings.perSecond < Math.min(elapsedMs(), endMs); sent++)
    void take((sent * 1000) / settings.perSecond);
while (open && elapsedMs() < endMs + settings.companyMs + LAST_ANSWERS_MS) await nextTurn();
process.send!({ own: own.buckets, paid: own.count, unanswered: open, errors } satisfies PayersResult);

async function take(dueMs: number) {
  open++;
  try {
    const waitedMs = settings.call === "between two transactions" ? await between() : await sql.begin(inside);
    own.add(elapsedMs() - dueMs - waitedMs);
  } catch {
    errors++;
  } finally {
    open--;
  }
}

async function between(through = payments): Promise<number> {
  const number = ++order;
  const { payment } = await through.start(number, `press ${number}`, price);
  const from = performance.now();
  if (settings.companyMs) await Bun.sleep(settings.companyMs);
  const waitedMs = performance.now() - from;
  await through.settle(payment.id, "paid");
  return waitedMs;
}

function inside(tx: SQL): Promise<number> {
  return between(new Payments(tx));
}

function nextTurn(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}
