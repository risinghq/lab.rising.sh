import { RedisClient } from "bun";
import type { Limit } from "../../src/bucket";
import { followLimitChanges, publishLimitChange } from "../../src/limit-changes";
import { LimitCache } from "../../src/limits";
import { FLEET, FREE, type Lab } from "../lab";

const CHANGES = 500;
const KEY = "sk_live_1";
const GIVE_UP_MS = 10_000;

/** How long until every gateway uses a new limit, and what a lost connection does to it. */
export async function limitChange(lab: Lab) {
  const overrides = new Map<string, Limit>();
  const records = { plans: new Map([["free", FREE]]), planOf: { get: () => "free" }, overrides };
  const now = () => performance.now() / 1000;
  const fleet = await Promise.all(
    Array.from({ length: FLEET }, async () => {
      const limits = new LimitCache(records, now);
      const client = new RedisClient(lab.redis.url);
      await followLimitChanges(client, limits);
      return { limits, client };
    }),
  );
  const withOther = (limit: Limit) => fleet.filter(({ limits }) => limits.get(KEY) !== limit).length;
  const change = async () => {
    const limit = { capacity: 1, rate: 1 };
    withOther(limit);
    overrides.set(KEY, limit);
    const began = performance.now();
    await publishLimitChange(lab.redis.client, KEY);
    return { limit, waited: () => performance.now() - began };
  };

  const waits: number[] = [];
  for (let n = 0; n < CHANGES; n++) {
    const { limit, waited } = await change();
    while (withOther(limit)) await new Promise((resolve) => setImmediate(resolve));
    waits.push(waited());
  }
  waits.sort((a, b) => a - b);

  // Every gateway loses its connection, and support changes the limit before any is back.
  await lab.redis.client.send("CLIENT", ["KILL", "TYPE", "pubsub"]);
  const { limit, waited } = await change();
  const missed = withOther(limit);
  while (withOther(limit) && waited() < GIVE_UP_MS) await Bun.sleep(5);
  const lost = { missed, stillOld: withOther(limit), ms: Math.round(waited()) };

  const next = await change();
  while (withOther(next.limit) && next.waited() < GIVE_UP_MS) await Bun.sleep(5);
  const afterwards = { stillOld: withOther(next.limit), ms: Math.round(next.waited()) };
  for (const { client } of fleet) client.close();
  return { p50: round(waits[CHANGES / 2]!), p99: round(waits[Math.floor(CHANGES * 0.99)]!), lost, afterwards };
}

const round = (ms: number) => Number(ms.toPrecision(3));
