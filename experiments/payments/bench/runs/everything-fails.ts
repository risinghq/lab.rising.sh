import { Servers } from "@lab/bench-kit/servers";
import { compare } from "../../src/nightly";
import type { Patience } from "../../src/pay";
import { CompanyServer } from "../company";
import type { Lab } from "../lab";
import type { ShopSettings } from "../run-shop";

const SHOPS = 4;
const SECONDS = 40;
const AWAY = { from: 12, to: 28 };
const SETTLED_WITHIN_SECONDS = 600;
const PORT = 18_480;
/** A minute, made shorter. */
const PATIENCE: Patience = { askAgainAfter: 3, keyLives: 3600, atOnce: 20 };

/** Kills shops while customers pay, loses answers, repeats events, and takes the card company away for a while. */
export async function everythingFails(lab: Lab) {
  await lab.clear();
  const company = new CompanyServer({ slowMs: [50, 400], lost: 0.05, refused: 0.1 });
  company.reports = { url: `http://127.0.0.1:${PORT}/events`, neverSent: 0.1, copies: 3, lateMs: 600 };
  const settings: ShopSettings = {
    database: lab.url,
    company: company.url,
    port: PORT,
    customers: 100,
    pauseMs: 1000,
    askAfter: 3,
    patience: PATIENCE,
  };
  const start = (customers: number) =>
    Servers.start({
      main: new URL("../run-shop.ts", import.meta.url),
      processes: 1,
      cpus: lab.cpus.app,
      settings: { ...settings, customers },
    });
  const shops = await Promise.all(Array.from({ length: SHOPS }, () => start(settings.customers)));
  const from = performance.now();
  const seconds = () => (performance.now() - from) / 1000;
  let killed = 0;
  let mostWaiting = { started: 0, unknown: 0 };
  while (seconds() < SECONDS) {
    company.away = seconds() > AWAY.from && seconds() < AWAY.to;
    const at = killed++ % SHOPS;
    await shops[at]!.stop();
    shops[at] = await start(settings.customers);
    const now = await stuck(lab);
    if (now.started + now.unknown > mostWaiting.started + mostWaiting.unknown) mostWaiting = now;
    await Bun.sleep(400);
  }
  for (const shop of shops) await shop.stop();
  const openAtTheEnd = await stuck(lab);
  // One shop without customers settles the rest.
  const last = await start(0);
  const closedFrom = performance.now();
  const sinceClosed = () => (performance.now() - closedFrom) / 1000;
  for (let left = await open(lab); left > 0; left = await open(lab)) {
    if (sinceClosed() > SETTLED_WITHIN_SECONDS) throw new Error(`${left} payments, refunds and events are still open`);
    await Bun.sleep(200);
  }
  const settledAfterSeconds = Number(sinceClosed().toFixed(1));
  await last.stop();
  await company.stop();
  return {
    seconds: SECONDS,
    companyAwaySeconds: AWAY.to - AWAY.from,
    shopsKilled: killed,
    mostWaiting,
    openAtTheEnd,
    settledAfterSeconds,
    events: company.eventsSent,
    ...(await faults(lab, company)),
  };
}

/** Payments that nobody has worked on for longer than any call takes. */
async function stuck(lab: Lab) {
  const [waiting] = await lab.sql`
    SELECT count(*) FILTER (WHERE state = 'started')::int AS started, count(*) FILTER (WHERE state = 'unknown')::int AS unknown
    FROM payments WHERE state IN ('started', 'unknown') AND started_at < now() - interval '1 second'`;
  return waiting as { started: number; unknown: number };
}

const open = (lab: Lab) =>
  lab.count(lab.sql`
    SELECT (SELECT count(*) FROM payments WHERE state IN ('started', 'unknown'))::int
      + (SELECT count(*) FROM refunds WHERE state = 'started')::int
      + (SELECT count(*) FROM events WHERE applied_at IS NULL)::int AS n`);

/** Our books against the company's. Everything under `faults` must be 0. */
async function faults(lab: Lab, company: CompanyServer) {
  const { sql } = lab;
  const rows: { id: string; order: string; state: string; amount: number }[] =
    await sql`SELECT id::text, order_id::text AS order, state, amount::int FROM payments`;
  const orderOf = new Map(rows.map(({ id, order }) => [id, order]));
  const perOrder = Map.groupBy(company.charged, ({ reference }) => orderOf.get(reference));
  const differences = await compare(sql, company.charged, new Date(0), new Date(Date.now() + 60_000));
  const sentBack = [...company.refunds.values()].reduce((sum, { amount }) => sum + amount, 0);
  const charged = company.charged.reduce((sum, { amount }) => sum + amount, 0);
  const [{ owed }] = await sql`SELECT coalesce(sum(amount), 0)::int AS owed FROM entries WHERE account = 'card company'`;
  return {
    payments: rows.length,
    paid: rows.filter(({ state }) => state === "paid").length,
    refused: rows.filter(({ state }) => state === "refused").length,
    refunds: company.refunds.size,
    faults: {
      ordersChargedTwice: [...perOrder.values()].filter((charges) => charges.length > 1).length,
      chargesWeDoNotKnow: perOrder.get(undefined)?.length ?? 0,
      refusedHereAndPaidThere: rows.filter(({ id, state }) => state === "refused" && company.results.get(id) === "paid").length,
      bookedTwice: await lab.count(sql`
        SELECT count(*)::int AS n FROM (SELECT FROM entries WHERE reason = 'paid' GROUP BY payment_id HAVING count(*) > 2) twice`),
      moreReturnedThanPaid: await lab.count(sql`
        SELECT count(*)::int AS n FROM (
          SELECT FROM refunds JOIN payments ON payments.id = payment_id GROUP BY payments.id HAVING sum(refunds.amount) > payments.amount
        ) over`),
      booksAgainstTheCompany: owed - (charged - sentBack),
      linesInTheNightlyList: Object.values(differences).reduce((sum, lines) => sum + lines.length, 0),
    },
  };
}
