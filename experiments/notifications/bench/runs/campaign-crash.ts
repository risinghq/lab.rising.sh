import { Servers } from "@lab/bench-kit/servers";
import { CUSTOMERS, type Lab } from "../lab";
import { MAKER } from "../maker";
import type { Noted } from "../run-campaign";

const RECEIVERS = Math.min(CUSTOMERS, 1_000_000);
const ways: Noted[] = ["before the messages", "after the messages", "in the same transaction"];

/**
 * Makes the messages of a campaign while someone kills the process again and
 * again. Every second time its connection to Postgres ends first.
 */
export async function campaignCrash(lab: Lab) {
  const results: Record<string, object> = {};
  for (const noted of ways) {
    await lab.clear();
    const first = CUSTOMERS - RECEIVERS;
    await lab.sql`INSERT INTO campaigns (id, content, reached) VALUES (1, '{}', ${first})`;
    const killed = await killUntilDone(lab, noted);
    const [messages] = await lab.sql`
      WITH made AS (SELECT customer, count(*) AS n FROM messages GROUP BY customer)
      SELECT ${RECEIVERS}::int - count(*)::int AS "customersWithout", (count(*) FILTER (WHERE n > 1))::int AS "customersWithTwo"
      FROM made`;
    results[noted] = { killed, ...messages };
  }
  return { receivers: RECEIVERS, noted: results };
}

async function killUntilDone(lab: Lab, noted: Noted): Promise<number> {
  for (let killed = 0; ; killed++) {
    const maker = await Servers.start({
      main: new URL("../run-campaign.ts", import.meta.url),
      processes: 1,
      cpus: lab.cpus.app,
      settings: { database: lab.url, noted },
    });
    await Bun.sleep(20 + Math.random() * 80);
    const [{ done }] = await lab.sql`SELECT done FROM campaigns WHERE id = 1`;
    if (!done && killed % 2 === 1) await breakConnection(lab);
    await maker.stop();
    if (done) return killed;
  }
}

/** Postgres ends a statement whose client was killed. It takes the statement back only when the connection itself is ended. */
async function breakConnection(lab: Lab) {
  await lab.sql`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = ${MAKER}`;
}
