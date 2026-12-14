import { pay } from "../../src/checkout";
import { Payments } from "../../src/payments";
import { Seats } from "../../src/seats";
import { BankClient, BankServer } from "../bank";
import { EVENT, type Lab } from "../lab";
import { payAgainstTheClock } from "../other-holds";

const FANS = 1000;
const HOLD_SECONDS = 4;
const BANK_MS: [number, number] = [100, 2000];

/** Fans press pay at any moment of their hold, and the next fan waits for the seats. */
export async function slowBank(lab: Lab) {
  const bank = new BankServer({ slowMs: BANK_MS });
  const client = new BankClient(bank.url);
  const payments = new Payments(lab.sql);
  try {
    const clockRuns = await sell(lab, async (order) => {
      const end = await payAgainstTheClock(lab.sql, client, order);
      return end === "refund" ? "refund" : end === "sold" ? "sold" : "over";
    });
    const clockStops = await sell(lab, async (order) => {
      const end = await pay(payments, client, order, 100);
      return end === "yes" ? "sold" : end === "over" ? "over" : "refund";
    });
    return { fans: FANS, holdSeconds: HOLD_SECONDS, bankMs: BANK_MS, clockRuns, clockStops };
  } finally {
    await bank.stop();
  }
}

type End = "sold" | "over" | "refund";

async function sell(lab: Lab, checkout: (order: number) => Promise<End>) {
  await lab.clear();
  const seats = new Seats(lab.sql, HOLD_SECONDS);
  const ends = { sold: 0, over: 0, refund: 0 };
  await Promise.all(
    Array.from({ length: FANS }, async (_, fan) => {
      const hold = await seats.hold(EVENT, fan + 1, [fan * 2 + 1, fan * 2 + 2]);
      if (!hold.ok) throw new Error("The first fan did not get open seats");
      await Bun.sleep(Math.random() * HOLD_SECONDS * 1000);
      ends[await checkout(hold.order)]++;
    }),
  );
  return { ...ends, soldTwice: await lab.soldTwice() };
}
