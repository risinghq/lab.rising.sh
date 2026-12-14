import { queueOf } from "../../src/messages";
import { Asks } from "../asks";
import { type Lab, PHONES, type Workers } from "../lab";
import { pace } from "../pace";
import { ProviderServer } from "../provider";

const SECONDS = 40;
const MAILS_A_SECOND = 50;
const TEXTS_A_SECOND = 50;
const MAIL_MS = 20_000;

const ways = {
  "100 places for all": { places: { all: 100 }, mail: "all", text: "all" },
  "100 places for each channel": { places: { mail: 100, text: 100 }, mail: "mail", text: "text" },
};

/** Codes by text while the mail provider needs 20 seconds for a call. */
export async function slowMail(lab: Lab) {
  const results: Record<string, object> = {};
  for (const [name, { places, mail, text }] of Object.entries(ways)) {
    await lab.clear();
    const mails = new ProviderServer({ slowMs: [MAIL_MS, MAIL_MS], keepsIds: true });
    const texts = new ProviderServer({ slowMs: [50, 150], keepsIds: true });
    const lines: Workers["lines"] = [
      { queue: queueOf("order", "mail"), channel: "mail", places: mail, allowance: null },
      { queue: queueOf("code", "text"), channel: "text", places: text, allowance: null },
    ];
    const workers = await lab.startWorkers(1, { mail: mails, text: texts }, { places, lines });
    const asks = new Asks(lab);
    const others = new Asks(lab);
    try {
      await Promise.all([
        pace(MAILS_A_SECOND, SECONDS, (n) => others.ask({ customer: 1 + (n % PHONES), kind: "order", channel: "mail" })),
        pace(TEXTS_A_SECOND, SECONDS, (n) => asks.ask({ customer: 1 + (n % PHONES), kind: "code", channel: "text" })),
      ]);
      results[name] = { texts: asks.delays(texts), mailsArrived: mails.delivered.size };
    } finally {
      await workers.stop();
      await Promise.all([mails.stop(), texts.stop()]);
    }
  }
  return { mailsASecond: MAILS_A_SECOND, textsASecond: TEXTS_A_SECOND, mailTakesMs: MAIL_MS, ways: results };
}
