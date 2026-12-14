import { describe, expect, test } from "bun:test";
import type { Limit } from "./bucket";
import { Gateway } from "./gateway";
import { LimitCache, type LimitRecords } from "./limits";
import { MemoryStore } from "./store";

const free: Limit = { capacity: 100, rate: 100 / 60 };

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
    return { limits, gateway: new Gateway({ store, limits, now, gateways }) };
  });
  return { clock, records, store, servers };
}

function call(gateway: Gateway, key: string) {
  return gateway.handle(new Request("http://api/v1/orders", { headers: { authorization: `Bearer ${key}` } }));
}

async function statuses(gateway: Gateway, key: string, n: number) {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push((await call(gateway, key)).status);
  return out;
}

describe("gateway", () => {
  test("allows a full burst, then refuses with Retry-After until a token refills", async () => {
    const { clock, servers } = fleet();
    const { gateway } = servers[0]!;

    expect((await statuses(gateway, "sk_a", 100)).every((s) => s === 200)).toBe(true);
    const refused = await call(gateway, "sk_a");
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("1");
    expect(refused.headers.get("ratelimit")).toBe('"key";a=0;w=60');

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

    records.overrides.set("sk_a", { capacity: 5, rate: 5 / 60 });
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

  test("refuses a request without a known bearer key", async () => {
    const { servers } = fleet();
    const { gateway } = servers[0]!;
    expect((await call(gateway, "sk_unknown")).status).toBe(401);
    expect((await gateway.handle(new Request("http://api/v1/orders", { headers: { "x-api-key": "sk_a" } }))).status).toBe(401);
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
