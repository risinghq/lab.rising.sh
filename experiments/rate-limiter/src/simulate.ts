/**
 * Runs the four claims in agent-design.md against the real Gateway with a
 * fake clock, in process: 30 gateways share one store, one key runs away at
 * 5,000 requests a second, and 50 well-behaved keys send 1 a second. At t=60
 * support lowers the runaway key's limit. Writes per-second series to
 * results.json for the experiment page and prints the summary.
 */
import { Gateway } from "./gateway";
import { LimitCache, type LimitRecords } from "./limits";
import { MemoryStore } from "./store";

const GATEWAYS = 30;
const SECONDS = 120;
const RUNAWAY_RPS = 5000;
const QUIET_KEYS = 50;
const CHANGE_AT = 60;
const free = { capacity: 100, rate: 100 / 60 };
const history = { capacity: 10, rate: 10 / 60 };
const lowered = { capacity: 10, rate: 10 / 60 };

const clock = { now: 0 };
const now = () => clock.now;
const records: LimitRecords = {
  plans: new Map([["free", { all: free, history }]]),
  planOf: new Map([["sk_runaway", "free"], ...Array.from({ length: QUIET_KEYS }, (_, i) => [`sk_quiet_${i}`, "free"] as [string, string])]),
  overrides: new Map(),
};
const store = new MemoryStore(now);
const servers = Array.from({ length: GATEWAYS }, () => {
  const limits = new LimitCache(records, now);
  return { limits, gateway: new Gateway({ store, limits, withoutKey: history, now, gateways: GATEWAYS }) };
});

interface Second {
  t: number;
  runawayAllowed: number;
  quietAllowed: number;
  quietSent: number;
  storeCalls: number;
}

function request(key: string, i: number) {
  const { gateway } = servers[i % GATEWAYS]!;
  return gateway.handle(new Request("http://api/v1/orders", { headers: { authorization: `Bearer ${key}` } }));
}

const series: Second[] = [];
let firstRefusalAfterChange: number | undefined;
let allowedAfterChange = 0;

for (let t = 0; t < SECONDS; t++) {
  if (t === CHANGE_AT) {
    records.overrides.set("sk_runaway", { all: lowered });
    for (const { limits } of servers) limits.invalidate("sk_runaway");
  }
  const second: Second = { t, runawayAllowed: 0, quietAllowed: 0, quietSent: 0, storeCalls: 0 };
  const callsBefore = store.calls;

  for (let i = 0; i < RUNAWAY_RPS; i++) {
    clock.now = t + i / RUNAWAY_RPS;
    const res = await request("sk_runaway", i);
    if (res.status === 200) {
      second.runawayAllowed++;
      if (t >= CHANGE_AT) allowedAfterChange++;
    } else if (t >= CHANGE_AT && firstRefusalAfterChange === undefined) {
      firstRefusalAfterChange = clock.now - CHANGE_AT;
    }
    if (i % (RUNAWAY_RPS / QUIET_KEYS) === 0) {
      const k = i / (RUNAWAY_RPS / QUIET_KEYS);
      second.quietSent++;
      if ((await request(`sk_quiet_${k}`, i + k)).status === 200) second.quietAllowed++;
    }
  }
  second.storeCalls = store.calls - callsBefore;
  series.push(second);
}

const before = series.slice(0, CHANGE_AT);
const sum = (rows: Second[], f: (s: Second) => number) => rows.reduce((n, s) => n + f(s), 0);
const allowedBefore = sum(before, (s) => s.runawayAllowed);
const budgetBefore = free.capacity + free.rate * CHANGE_AT;
// The runaway key has drained its bucket by the change, so the clamp leaves
// no saved tokens and only the lowered refill rate applies.
const budgetAfter = lowered.rate * (SECONDS - CHANGE_AT);
const steadyCalls = series.slice(5, CHANGE_AT).map((s) => s.storeCalls);

const summary = {
  quietAllowedShare: sum(series, (s) => s.quietAllowed) / sum(series, (s) => s.quietSent),
  runawayAllowedBeforeChange: allowedBefore,
  runawayBudgetBeforeChange: budgetBefore,
  runawayOverBudget: allowedBefore / budgetBefore - 1,
  runawayAllowedAfterChange: allowedAfterChange,
  runawayBudgetAfterChange: budgetAfter,
  runawayStoreCallsPerSecond: steadyCalls.reduce((a, b) => a + b, 0) / steadyCalls.length - QUIET_KEYS,
  runawayStoreCallsWithoutCache: RUNAWAY_RPS,
  limitChangeAppliedAfterSeconds: firstRefusalAfterChange,
  liveBucketsAtEnd: store.size,
};

await Bun.write(new URL("../results.json", import.meta.url), JSON.stringify({ summary, series }, null, 2) + "\n");
console.table(summary);
