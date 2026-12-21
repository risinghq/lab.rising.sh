import { describe, expect, test } from "bun:test";
import { Gateway } from "./gateway";
import { LimitCache, type LimitRecords } from "./limits";
import { MemoryStore } from "./store";

const free = { all: { capacity: 100, rate: 100 / 60 }, history: { capacity: 10, rate: 10 / 60 } };
const withoutKey = { capacity: 10, rate: 10 / 60 };

function fleet(gateways = 1) {
  const clock = { now: 0 };
  const now = () => clock.now;
  const records: LimitRecords = {
    plans: new Map([["free", free]]),
    planOf: new Map([
      ["sk_a", "free"],
      ["sk_b", "free"],
    ]),
    overrides: new Map(),
  };
  const store = new MemoryStore(now);
  const servers = Array.from({ length: gateways }, () => {
    const limits = new LimitCache(records, now);
    return { limits, gateway: new Gateway({ store, limits, withoutKey, now, gateways }) };
  });
  return { clock, records, store, servers };
}

function call(gateway: Gateway, key: string, path = "orders") {
  return gateway.handle(new Request(`http://api/v1/${path}`, { headers: { authorization: `Bearer ${key}` } }));
}

function callFrom(gateway: Gateway, addresses: string) {
  return gateway.handle(new Request("http://api/v1/orders", { headers: { "x-forwarded-for": addresses } }));
}

async function statuses(gateway: Gateway, key: string, n: number, path?: string) {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push((await call(gateway, key, path)).status);
  return out;
}

const passed = (all: number[]) => all.filter((status) => status === 200).length;

describe("gateway", () => {
  test("allows a full burst, then refuses with Retry-After until a token refills", async () => {
    const { clock, servers } = fleet();
    const { gateway } = servers[0]!;

    expect((await statuses(gateway, "sk_a", 100)).every((s) => s === 200)).toBe(true);
    const refused = await call(gateway, "sk_a");
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("1");
    expect(refused.headers.get("ratelimit")).toBe('"all";a=0;w=60');

    clock.now = 0.6;
    expect((await call(gateway, "sk_a")).status).toBe(200);
  });

  test("holds one limit across gateways sharing the store", async () => {
    const { servers } = fleet(30);
    let allowed = 0;
    for (let i = 0; i < 200; i++) {
      if ((await call(servers[i % 30]!.gateway, "sk_a")).status === 200) allowed++;
    }
    expect(allowed).toBe(100);
  });

  test("a download takes from both limits, and a refused one takes from neither", async () => {
    const { servers } = fleet(2);
    const { gateway } = servers[0]!;
    expect(passed(await statuses(gateway, "sk_a", 30, "history/2025"))).toBe(10);
    const refused = await call(gateway, "sk_a", "history/2025");
    expect(refused.headers.get("ratelimit-policy")).toBe('"all";q=100;w=60, "history";q=10;w=60');
    expect(await refused.json()).toEqual({ error: "rate limit exceeded", limit: "history", retryAfter: 6 });

    // The other gateway did not see the refusal, so it asks the store.
    const asked = await call(servers[1]!.gateway, "sk_a", "history/2025");
    expect(asked.headers.get("ratelimit")).toBe('"all";a=90;w=6, "history";a=0;w=60');
    expect(passed(await statuses(gateway, "sk_a", 100))).toBe(90);
  });

  test("limits a caller without a key by the address our load balancer saw", async () => {
    const { servers } = fleet();
    const { gateway } = servers[0]!;
    const out: number[] = [];
    for (let i = 0; i < 12; i++) out.push((await callFrom(gateway, `10.0.0.${i}, 203.0.113.7`)).status);
    expect(passed(out)).toBe(10);
    expect((await callFrom(gateway, "203.0.113.7, 203.0.113.8")).status).toBe(200);
  });

  test("a refused key costs no store call until its retry time", async () => {
    const { clock, store, servers } = fleet();
    const { gateway } = servers[0]!;
    await statuses(gateway, "sk_a", 101);
    const before = store.calls;

    await statuses(gateway, "sk_a", 500);
    expect(store.calls).toBe(before);

    clock.now = 0.6;
    await call(gateway, "sk_a");
    expect(store.calls).toBe(before + 1);
  });

  test("an override applies on invalidate and clamps tokens already saved", async () => {
    const { records, servers } = fleet();
    const { gateway, limits } = servers[0]!;
    await statuses(gateway, "sk_a", 10);

    records.overrides.set("sk_a", { all: { capacity: 5, rate: 5 / 60 } });
    limits.invalidate("sk_a");

    expect(await statuses(gateway, "sk_a", 6)).toEqual([200, 200, 200, 200, 200, 429]);
  });

  test("fails open to the gateway's share of the limit when the store is down", async () => {
    const { store, servers } = fleet(4);
    const { gateway } = servers[0]!;
    store.down = true;

    const out = await statuses(gateway, "sk_a", 26);
    expect(out.filter((s) => s === 200)).toHaveLength(25);
    expect(out.at(-1)).toBe(429);
  });

  test("refuses a request with a key it does not know", async () => {
    const { servers } = fleet();
    const { gateway } = servers[0]!;
    expect((await call(gateway, "sk_unknown")).status).toBe(401);
    const otherScheme = new Request("http://api/v1/orders", { headers: { authorization: "Basic sk_a" } });
    expect((await gateway.handle(otherScheme)).status).toBe(401);
  });

  test("drops a key's bucket once it has refilled", async () => {
    const { clock, store, servers } = fleet();
    const { gateway } = servers[0]!;
    await statuses(gateway, "sk_a", 3);
    await statuses(gateway, "sk_b", 100);
    expect(store.size).toBe(2);

    clock.now = 1.81;
    expect(store.size).toBe(1);
    clock.now = 60.01;
    expect(store.size).toBe(0);
  });
});
