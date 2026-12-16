/** A process of clients that ask the shards, at a fixed rate or as fast as the answers come. */
import { Histogram } from "@lab/bench-kit/histogram";
import { seeded } from "@lab/bench-kit/random";
import { SQL } from "bun";

export type Kind =
  /** The newest tasks of one company, from each shard that holds them. */
  | "read"
  /** A new task in one project of a company. */
  | "write"
  /** One task by its id, from the shard that the caller knows. */
  | "idKnown"
  /** One task by its id, from every shard, because the id does not say which. */
  | "idAsked";

export interface Target {
  company: number;
  /** How often this company is asked, against the others. */
  weight: number;
  group: string;
  /** The shard and the part of each project. */
  shards: number[];
  parts: number[];
}

export interface Traffic {
  urls: string[];
  /** Requests a second over all processes. 0 sends the next request as soon as one is answered. */
  perSecond: number;
  /** Requests open at once in each process, when perSecond is 0. */
  workers: number;
  /** Connections to each shard from each process. */
  connections: number;
  seconds: number;
  mix: Partial<Record<Kind, number>>;
  targets: Target[];
  ids: { id: string; shard: number }[];
}

export interface ClientsSettings extends Traffic {
  number: number;
  seed: number;
}

export interface Tally {
  latency: number[];
  errors: number;
}

export interface ClientsResult {
  /** By group, then kind. */
  tallies: Record<string, Tally>;
  unanswered: number;
}

const LAST_ANSWERS_MS = 10_000;
const settings: ClientsSettings = await Bun.file(Bun.argv[2]!).json();
const random = seeded(settings.seed);
const shards = settings.urls.map((url) => new SQL(url, { max: settings.connections }));
const tallies = new Map<string, { latency: Histogram; errors: number }>();
const kinds = Object.entries(settings.mix) as [Kind, number][];
const kindTotal = kinds.reduce((sum, [, weight]) => sum + weight, 0);
const cumulative: number[] = [];
settings.targets.reduce((sum, { weight }) => (cumulative.push(sum + weight), sum + weight), 0);
let open = 0;

await Promise.all(shards.flatMap((sql) => Array.from({ length: settings.connections }, () => sql`SELECT 1`)));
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
  tallies: Object.fromEntries([...tallies].map(([name, { latency, errors }]) => [name, { latency: latency.buckets, errors }])),
  unanswered: open,
} satisfies ClientsResult);

async function ask(dueMs: number) {
  const kind = pickKind();
  const target = kind === "read" || kind === "write" ? pickTarget() : null;
  const name = `${target?.group ?? "any"}/${kind}`;
  const tally = tallies.get(name) ?? { latency: new Histogram(), errors: 0 };
  tallies.set(name, tally);
  open++;
  try {
    await send(kind, target);
    tally.latency.add(elapsedMs() - dueMs);
  } catch {
    tally.errors++;
  } finally {
    open--;
  }
}

async function send(kind: Kind, target: Target | null) {
  if (kind === "read") {
    const asked = [...new Set(target!.shards)];
    const lists = await Promise.all(
      asked.map((shard) => shards[shard]!`
        SELECT id, title, done, created_at FROM tasks WHERE company = ${target!.company}
        ORDER BY created_at DESC LIMIT 50`),
    );
    if (!lists.some((rows) => rows.length)) throw new Error("A company with no tasks");
    return;
  }
  if (kind === "write") {
    const project = Math.floor(random() * target!.shards.length);
    await shards[target!.shards[project]!]!`
      INSERT INTO tasks (id, company, part, project, title)
      VALUES ((random() * 9e18)::bigint, ${target!.company}, ${target!.parts[project]!}, ${project}, 'new task')`;
    return;
  }
  const { id, shard } = settings.ids[Math.floor(random() * settings.ids.length)]!;
  const asked = kind === "idKnown" ? [shard] : shards.map((_, s) => s);
  const lists = await Promise.all(asked.map((s) => shards[s]!`SELECT id, title FROM tasks WHERE id = ${id}::bigint`));
  if (!lists.some((rows) => rows.length)) throw new Error("A task that is not there");
}

function pickKind(): Kind {
  let left = random() * kindTotal;
  for (const [kind, weight] of kinds) if ((left -= weight) < 0) return kind;
  return kinds.at(-1)![0];
}

function pickTarget(): Target {
  const value = random() * cumulative.at(-1)!;
  let low = 0;
  let high = cumulative.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (cumulative[middle]! > value) high = middle;
    else low = middle + 1;
  }
  return settings.targets[low]!;
}

function nextTurn(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}
