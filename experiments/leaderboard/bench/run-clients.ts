/** A process of game servers that ask Redis for ranks and record the end of matches. */
import { Histogram } from "@lab/bench-kit/histogram";
import { seeded } from "@lab/bench-kit/random";
import { RedisClient } from "bun";
import { rankOf, record, top } from "../src/board";
import { packed } from "../src/score";

export type Kind =
  /** One player's rank. */
  | "rank"
  /** One player's new score after a match. */
  | "update"
  /** The best ten. */
  | "top";

export interface Traffic {
  url: string;
  /** Requests a second over all processes. 0 sends the next request as soon as one is answered. */
  perSecond: number;
  /** Requests open at once in each process, when perSecond is 0. */
  workers: number;
  seconds: number;
  players: number;
  seasonSeconds: number;
  meanPoints: number;
  mix: Partial<Record<Kind, number>>;
}

export interface ClientsSettings extends Traffic {
  seed: number;
}

export interface ClientsResult {
  /** Latency buckets and errors by kind. */
  tallies: Record<string, { latency: number[]; errors: number }>;
  unanswered: number;
}

const LAST_ANSWERS_MS = 10_000;
const settings: ClientsSettings = await Bun.file(Bun.argv[2]!).json();
const random = seeded(settings.seed);
const redis = new RedisClient(settings.url);
const tallies = new Map<Kind, { latency: Histogram; errors: number }>();
const kinds = Object.entries(settings.mix) as [Kind, number][];
const kindTotal = kinds.reduce((sum, [, weight]) => sum + weight, 0);
let open = 0;

await redis.ping();
const started = new Promise<number>((resolve) => process.once("message", resolve));
process.send!("ready");
const startAt = await started;
const elapsedMs = () => performance.timeOrigin + performance.now() - startAt;
const endMs = settings.seconds * 1000;
while (elapsedMs() < 0) await Bun.sleep(1);

if (settings.perSecond)
  for (let sent = 0; elapsedMs() < endMs; await nextTurn())
    for (; (sent * 1000) / settings.perSecond < Math.min(elapsedMs(), endMs); sent++)
      void ask((sent * 1000) / settings.perSecond);
else
  await Promise.all(
    Array.from({ length: settings.workers }, async () => {
      while (elapsedMs() < endMs) await ask(elapsedMs());
    }),
  );
while (open && elapsedMs() < endMs + LAST_ANSWERS_MS) await nextTurn();
process.send!({
  tallies: Object.fromEntries([...tallies].map(([kind, { latency, errors }]) => [kind, { latency: latency.buckets, errors }])),
  unanswered: open,
} satisfies ClientsResult);

async function ask(dueMs: number) {
  const kind = pickKind();
  const tally = tallies.get(kind) ?? { latency: new Histogram(), errors: 0 };
  tallies.set(kind, tally);
  open++;
  try {
    await send(kind);
    tally.latency.add(elapsedMs() - dueMs);
  } catch {
    tally.errors++;
  } finally {
    open--;
  }
}

async function send(kind: Kind) {
  const player = 1 + Math.floor(random() * settings.players);
  if (kind === "rank") {
    if ((await rankOf(redis, player)) === null) throw new Error("A player with no rank");
  } else if (kind === "update") {
    const points = Math.floor(-Math.log(1 - random()) * settings.meanPoints);
    const secondsLeft = Math.floor(random() * settings.seasonSeconds);
    await record(redis, player, packed(points, secondsLeft));
  } else if ((await top(redis, 10)).length !== 10) throw new Error("A short top ten");
}

function pickKind(): Kind {
  let left = random() * kindTotal;
  for (const [kind, weight] of kinds) if ((left -= weight) < 0) return kind;
  return kinds.at(-1)![0];
}

function nextTurn(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}
