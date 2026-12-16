import { SQL } from "bun";
import { Lease } from "../../src/lease";
import { buy } from "../../src/shop";
import type { Lab } from "../lab";
import { SPLIT } from "../settings";
import { nextOrder, TIMED_OUT, within } from "../timing";

type Side = "virginia" | "iowa";

const CASES = [
  { how: "Iowa takes over when Virginia stops answering", lease: false, waits: false },
  { how: "a region sells only while the witness backs it", lease: true, waits: false },
  { how: "the witness, and Virginia waits for Iowa on each sale", lease: true, waits: true },
];

interface Sale {
  id: number;
  item: number;
  side: Side;
  /** Milliseconds from the moment the network split. Negative before it. */
  at: number;
}

/**
 * Shoppers near Virginia and near Iowa buy the last units of a hundred items.
 * Then the network parts Virginia from everything else for a while. Iowa sees
 * Virginia go quiet and takes over. Did any unit sell twice, and did any
 * confirmed sale vanish?
 */
export async function split(lab: Lab) {
  const cases = [];
  for (const mode of CASES) {
    cases.push({ how: mode.how, lease: mode.lease, waitsForIowa: mode.waits, ...(await splitOnce(lab, mode)) });
    await lab.fresh();
  }
  return { items: SPLIT.items, unitsPerItem: SPLIT.unitsPerItem, buysPerSecond: SPLIT.buysPerSecond, splitSeconds: SPLIT.splitSeconds, cases };
}

async function splitOnce(lab: Lab, { lease, waits }: { lease: boolean; waits: boolean }) {
  await lab.waitFor(waits ? "iowa" : "");
  const pool = (url: string) => new SQL(url, { max: SPLIT.connections });
  const virginia = pool(lab.virginiaUrl("virginia"));
  const iowaToVirginia = pool(lab.virginiaUrl("iowa"));
  const monitor = new SQL(lab.virginiaUrl("iowa"), { max: 1 });
  let iowa: SQL | null = null;
  const leases = { virginia: new Lease(SPLIT.leaseMs), iowa: new Lease(SPLIT.leaseMs) };
  let running = true;
  let splitAt = Infinity;
  let promotedAt: number | null = null;
  const sales: Sale[] = [];
  const refused = { virginia: 0, iowa: 0 };
  const soldOut = { virginia: 0, iowa: 0 };

  /** Keeps asking the witness for this side's lease, once a second. */
  const renew = async (side: Side) => {
    while (running) {
      const askedAt = Date.now();
      const until = await lab.askWitness(side);
      if (typeof until === "number") leases[side].granted(askedAt);
      await Bun.sleep(Math.max(0, askedAt + SPLIT.renewEveryMs - Date.now()));
    }
  };

  /** Iowa checks Virginia and takes over once Virginia has missed enough checks in a row. */
  const watch = async () => {
    let missed = 0;
    while (running && missed < SPLIT.missesToFail) {
      const checkedAt = performance.now();
      const answer = await within(monitor`SELECT 1`, SPLIT.checkTimeoutMs).catch(() => TIMED_OUT);
      missed = answer === TIMED_OUT ? missed + 1 : 0;
      await Bun.sleep(Math.max(0, checkedAt + SPLIT.checkEveryMs - performance.now()));
    }
    if (!running) return;
    if (lease) {
      while (running && !leases.iowa.holds(Date.now())) {
        const askedAt = Date.now();
        if (typeof (await lab.askWitness("iowa")) === "number") leases.iowa.granted(askedAt);
        else await Bun.sleep(SPLIT.renewEveryMs);
      }
      void renew("iowa");
    }
    await lab.promote("iowa");
    iowa = pool(lab.copyUrl("iowa"));
    promotedAt = performance.now() - splitAt;
  };

  /** Which database a shopper on this side writes to, and whose lease must hold for it. */
  const route = (side: Side): { sql: SQL; holder: Side } =>
    side === "virginia" ? { sql: virginia, holder: "virginia" } : iowa ? { sql: iowa, holder: "iowa" } : { sql: iowaToVirginia, holder: "virginia" };

  const shop = async (side: Side) => {
    const start = performance.now();
    for (let sent = 0; running; sent++) {
      const due = start + (sent * 1000) / SPLIT.buysPerSecond;
      if (due > performance.now()) await Bun.sleep(due - performance.now());
      const { sql, holder } = route(side);
      const backed = () => !lease || leases[holder].holds(Date.now());
      if (!backed()) {
        refused[side]++;
        continue;
      }
      const id = nextOrder();
      const item = 1 + Math.floor(Math.random() * SPLIT.items);
      within(buy(sql, id, item, side), SPLIT.checkTimeoutMs).then(
        (bought) => {
          if (bought === TIMED_OUT || !running) refused[side]++;
          else if (!bought) soldOut[side]++;
          // A sale that ends after the lease is not confirmed: another region may own the stock by now.
          else if (!backed()) refused[side]++;
          else sales.push({ id, item, side, at: performance.now() - splitAt });
        },
        () => refused[side]++,
      );
    }
  };

  if (lease) {
    void renew("virginia");
    while (!leases.virginia.holds(Date.now())) await Bun.sleep(50);
  }
  const shoppers = [shop("virginia"), shop("iowa")];
  await Bun.sleep(SPLIT.beforeSeconds * 1000);
  await lab.cut("iowaToVirginia", "tokyoToVirginia", "virginiaToAmsterdam");
  splitAt = performance.now();
  const failover = watch();
  await Bun.sleep(SPLIT.splitSeconds * 1000);
  running = false;
  await Promise.all(shoppers);
  await failover;

  const survivor = iowa ?? virginia;
  const kept = new Set((await survivor`SELECT id FROM orders`).map((row: { id: string | number }) => Number(row.id)));
  for (const sql of [virginia, iowaToVirginia, monitor, iowa]) await sql?.close({ timeout: 0 });

  const sold = new Map<number, number>();
  for (const { item } of sales) sold.set(item, (sold.get(item) ?? 0) + 1);
  const oversold = [...sold.values()].reduce((total, units) => total + Math.max(0, units - SPLIT.unitsPerItem), 0);
  const of = (side: Side) => sales.filter((sale) => sale.side === side);
  const seconds = (ms: number | undefined) => (ms === undefined ? null : Math.round(ms / 100) / 10);
  return {
    confirmed: sales.length,
    oversold,
    lost: sales.filter(({ id }) => !kept.has(id)).length,
    iowaTookOverAfter: seconds(promotedAt ?? undefined),
    virginia: {
      soldDuringSplit: of("virginia").filter((sale) => sale.at >= 0).length,
      lastSaleAfter: seconds(Math.max(...of("virginia").map((sale) => sale.at))),
      refused: refused.virginia,
      soldOut: soldOut.virginia,
    },
    iowa: {
      soldDuringSplit: of("iowa").filter((sale) => sale.at >= 0).length,
      firstSaleAfter: seconds(of("iowa").find((sale) => sale.at >= 0 && promotedAt !== null && sale.at >= promotedAt)?.at),
      refused: refused.iowa,
      soldOut: soldOut.iowa,
    },
  };
}
