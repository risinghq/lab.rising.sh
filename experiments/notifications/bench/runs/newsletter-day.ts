import { nextPart } from "../../src/campaign";
import { queueOf } from "../../src/messages";
import { Asks } from "../asks";
import { CUSTOMERS, type Lab, type Workers } from "../lab";
import { pace } from "../pace";
import { ProviderServer } from "../provider";

const SECONDS = 40;
const BURST_AT = 20;
const BURST = 1000;
const CODES_A_SECOND = 100;
const PROVIDER_LIMIT = 1000;

const NEWSLETTER = queueOf("newsletter", "mail");
const CODES = queueOf("code", "mail");
/** 950 a second and 50 at once stay inside 1,000 in every second. */
const ALL = { key: "mail", perSecond: 950, holds: 50, leaves: 0 };

const ways = {
  "one queue for all": { codesWaitIn: NEWSLETTER, newsletter: ALL, codes: ALL },
  "two queues, one limit": { codesWaitIn: CODES, newsletter: ALL, codes: ALL },
  "a fixed part for each": {
    codesWaitIn: CODES,
    newsletter: { key: "newsletter", perSecond: 760, holds: 40, leaves: 0 },
    codes: { key: "codes", perSecond: 190, holds: 10, leaves: 0 },
  },
  "the newsletter leaves some": { codesWaitIn: CODES, newsletter: { ...ALL, leaves: 20 }, codes: ALL },
};

/** Codes by mail while a newsletter leaves, through a provider that accepts 1,000 mails a second. */
export async function newsletterDay(lab: Lab) {
  await lab.clear();
  const customersASecond = await makeNewsletter(lab);
  const results: Record<string, object> = {};
  for (const [name, way] of Object.entries(ways)) results[name] = await oneWay(lab, way);
  return { customersASecond, codesASecond: CODES_A_SECOND, burst: BURST, ways: results };
}

async function makeNewsletter({ sql }: Lab): Promise<number> {
  await sql`INSERT INTO campaigns (id, content) VALUES (1, '{"title": "Monday"}')`;
  const from = performance.now();
  while (await nextPart(sql, 1)) {}
  const seconds = (performance.now() - from) / 1000;
  await sql.unsafe("VACUUM ANALYZE messages");
  return Math.round(CUSTOMERS / seconds);
}

async function oneWay(lab: Lab, { codesWaitIn, newsletter, codes }: (typeof ways)[keyof typeof ways]) {
  // The codes of the way before would come first.
  await lab.sql`DELETE FROM messages WHERE kind = 'code'`;
  const provider = new ProviderServer({ slowMs: [50, 150], perSecond: PROVIDER_LIMIT, keepsIds: true });
  const lines: Workers["lines"] = [
    { queue: NEWSLETTER, channel: "mail", places: "newsletter", allowance: newsletter },
    { queue: CODES, channel: "mail", places: "codes", allowance: codes },
  ];
  const workers = await lab.startWorkers(4, { mail: provider, text: provider }, {
    places: { newsletter: 100, codes: 100 },
    lines,
  });
  const asks = new Asks(lab);
  const ask = (n: number) =>
    asks.ask({ customer: 1 + (n % CUSTOMERS), kind: "code", channel: "mail", usefulFor: 300 }, codesWaitIn);
  const startedAt = Date.now();
  const burstAt = startedAt + BURST_AT * 1000;
  try {
    await Promise.all([
      pace(CODES_A_SECOND, SECONDS, ask),
      Bun.sleep(BURST_AT * 1000).then(() => Promise.all(Array.from({ length: BURST }, (_, n) => ask(n)))),
    ]);
  } finally {
    await workers.stop();
    await provider.stop();
  }
  const seconds = (Date.now() - startedAt) / 1000;
  const newsletters = [...provider.delivered.values()].filter(({ kind }) => kind === "newsletter").length;
  return {
    steady: asks.delays(provider, startedAt + 2000, burstAt),
    burst: asks.delays(provider, burstAt, burstAt + 1000),
    newslettersASecond: Math.round(newsletters / seconds),
    refusals: provider.tooFast,
  };
}
