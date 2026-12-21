/** A process with some of the gateways of the fleet. It sends them requests at a fixed rate. */
import { Histogram } from "@lab/bench-kit/histogram";
import { RedisClient } from "bun";
import { Gateway } from "../src/gateway";
import { GuardedStore, type Guard } from "../src/guarded-store";
import { LimitCache, type Plan } from "../src/limits";
import { RedisStore } from "../src/redis-store";
import { ShardedStore } from "../src/sharded-store";
import { MemoryStore } from "../src/store";

/** Requests of one kind of customer. */
export interface Kind {
  name: string;
  keys: number;
  perSecond: number;
  /** All requests of a key go to one gateway, as on a connection that stays open. */
  pinned?: boolean;
  /** Downloads of the history, which two limits cover. */
  downloads?: boolean;
}

export interface Traffic {
  /** One Redis, or several that share the keys. With none, each gateway keeps its own buckets. */
  urls: string[];
  /** Gateways in the whole fleet. */
  fleet: number;
  plan: Plan;
  kinds: Kind[];
  guard: Guard | null;
  /** Seconds at which each phase ends. The last one ends the run. */
  phases: number[];
}

export interface GatewaySettings extends Traffic {
  /** The numbers of the gateways in this process. */
  gateways: number[];
  processes: number;
}

export interface Count {
  allowed: number;
  refused: number;
  latency: number[];
}

export interface GatewayResult {
  /** For each phase, what each kind got. */
  phases: Record<string, Count>[];
  /** The most requests that waited at one moment. */
  waiting: number;
  unanswered: number;
}

const LAST_ANSWERS_MS = 5000;
const settings: GatewaySettings = JSON.parse(Bun.env.SETTINGS!);
const now = () => performance.now() / 1000;
const fleet = await Promise.all(settings.gateways.map(connect));
const started = new Promise<number>((resolve) => process.once("message", resolve));
process.send!("ready");
process.send!(await run(await started));

async function connect(number: number) {
  const { urls } = settings;
  const store = urls.length ? new ShardedStore(await Promise.all(urls.map(connectStore))) : new MemoryStore(now);
  const records = { plans: new Map([["plan", settings.plan]]), planOf: { get: () => "plan" }, overrides: new Map() };
  const limits = new LimitCache(records, now);
  const gateway = new Gateway({ store, limits, withoutKey: settings.plan.history, now, gateways: settings.fleet });
  return { number, gateway };
}

async function connectStore(url: string) {
  const redis = new RedisClient(url);
  await redis.connect();
  const store = new RedisStore(redis);
  return settings.guard ? new GuardedStore(store, now, settings.guard) : store;
}

async function run(startAt: number): Promise<GatewayResult> {
  const phases = settings.phases.map(() =>
    Object.fromEntries(settings.kinds.map(({ name }) => [name, { allowed: 0, refused: 0, latency: new Histogram() }])),
  );
  const kinds = settings.kinds.map((kind) => ({ ...kind, perMs: kind.perSecond / settings.processes / 1000, sent: 0 }));
  const end = settings.phases.at(-1)! * 1000;
  const elapsedMs = () => performance.timeOrigin + performance.now() - startAt;
  let open = 0;
  let waiting = 0;

  const send = async (kind: Kind, dueMs: number) => {
    const count = phases[settings.phases.findIndex((phase) => dueMs < phase * 1000)]![kind.name]!;
    const { number, gateway } = fleet[Math.floor(Math.random() * fleet.length)]!;
    waiting = Math.max(waiting, ++open);
    const { status } = await gateway.handle(requestOf(kind, keyOf(kind, number)));
    open--;
    count.latency.add(elapsedMs() - dueMs);
    count[status === 200 ? "allowed" : "refused"]++;
  };

  while (elapsedMs() < end) {
    const due = Math.min(elapsedMs(), end);
    for (const kind of kinds)
      for (; kind.sent / kind.perMs < due; kind.sent++) void send(kind, kind.sent / kind.perMs);
    await nextTurn();
  }
  while (open && elapsedMs() < end + LAST_ANSWERS_MS) await nextTurn();
  return {
    phases: phases.map((phase) =>
      Object.fromEntries(Object.entries(phase).map(([name, count]) => [name, { ...count, latency: count.latency.buckets }])),
    ),
    waiting,
    unanswered: open,
  };
}

function keyOf({ name, keys, pinned }: Kind, gateway: number): string {
  const n = pinned
    ? gateway + settings.fleet * Math.floor(Math.random() * Math.ceil(keys / settings.fleet))
    : Math.floor(Math.random() * keys);
  return `sk_${name}_${String(n).padStart(12, "0")}`;
}

function requestOf({ downloads }: Kind, key: string): Request {
  return new Request(`http://api/v1/${downloads ? "history" : "orders"}`, { headers: { authorization: `Bearer ${key}` } });
}

// Lets the answers that are waiting come in before more requests go out.
function nextTurn(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}
