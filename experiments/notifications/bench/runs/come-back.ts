import { queueOf } from "../../src/messages";
import { type Patience, PATIENCE } from "../../src/worker";
import { type Lab, PHONES } from "../lab";
import { until } from "../pace";
import { ProviderServer } from "../provider";

const TEXTS = 40_000;
const AWAY_SECONDS = 30;
/** Our guess of a weak provider, not a fact about one. */
const FALLS = { above: 2000, seconds: 5 };
const LIMIT = { key: "text", perSecond: 1500, holds: 50, leaves: 0 };
const MOST_SECONDS = 120;

/** Ten times shorter than the real waits, so the outage can be shorter too. */
const doubling: Patience = { firstWaitMs: 1000, longestWaitMs: 60_000, random: false };
const fixed: Patience = { ...doubling, longestWaitMs: 1000 };
const random: Patience = { ...doubling, random: true };
const breaker: Patience = { ...random, breaker: PATIENCE.breaker };

/** So few that the limit lets each of them use up its tries during the outage. */
const FEW_TEXTS = 2000;

const ways: Record<string, { patience: Patience; limited: boolean; texts?: number }> = {
  "a fixed wait": { patience: fixed, limited: false },
  "a wait that doubles": { patience: doubling, limited: false },
  "doubles, with a random part": { patience: random, limited: false },
  "and a breaker": { patience: breaker, limited: false },
  "only a shared limit": { patience: fixed, limited: true },
  "random, a breaker and a shared limit": { patience: breaker, limited: true },
  "five tries, no breaker": { patience: { ...random, mostTries: 5 }, limited: true, texts: FEW_TEXTS },
  "five tries and a breaker": { patience: { ...breaker, mostTries: 5 }, limited: true, texts: FEW_TEXTS },
};

/** Texts wait while the provider is away. Then it comes back. */
export async function comeBack(lab: Lab) {
  const results: Record<string, object> = {};
  for (const [name, way] of Object.entries(ways)) results[name] = await oneWay(lab, way);
  return { awaySeconds: AWAY_SECONDS, falls: FALLS, limit: LIMIT.perSecond, ways: results };
}

async function oneWay(lab: Lab, { patience, limited, texts = TEXTS }: (typeof ways)[string]) {
  await lab.clear();
  await lab.sql`
    INSERT INTO messages (customer, kind, channel, queue, content)
    SELECT 1 + n % ${PHONES}::int, 'order', 'text', ${queueOf("order", "text")}, '{}' FROM generate_series(1, ${texts}::int) n`;
  const provider = new ProviderServer({ slowMs: [20, 60], keepsIds: true, falls: FALLS });
  provider.away = true;
  const workers = await lab.startWorkers(4, { mail: provider, text: provider }, {
    patience,
    places: { text: 250 },
    lines: [{ queue: queueOf("order", "text"), channel: "text", places: "text", allowance: limited ? LIMIT : null }],
  });
  try {
    await Bun.sleep(AWAY_SECONDS * 1000);
    const callsWhileAway = provider.calls;
    const fallsBefore = provider.falls;
    provider.away = false;
    const allDoneAfterSeconds = await until(async () => (await lab.waiting()) === 0, MOST_SECONDS);
    const arrived = [...provider.delivered.values()].map(({ at }) => at);
    const [{ failed }] = await lab.sql`SELECT count(*)::int AS failed FROM messages WHERE state = 'failed'`;
    return {
      texts,
      callsWhileAway,
      uselessCallsAfter: provider.failed - callsWhileAway,
      fallsAgain: provider.falls - fallsBefore,
      allDoneAfterSeconds,
      arrived: arrived.length,
      givenUp: failed,
    };
  } finally {
    await workers.stop();
    await provider.stop();
  }
}
