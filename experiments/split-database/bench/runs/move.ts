import { Histogram } from "@lab/bench-kit/histogram";
import { seeded } from "@lab/bench-kit/random";
import type { SQL } from "bun";
import { partOf, PartMap } from "../../src/parts";
import { type Company, makeCompanies } from "../companies";
import type { Cluster, Lab } from "../lab";
import { COMPANIES, TASKS } from "../settings";
import { placedBy } from "../targets";

/** The big company's share of all tasks, so that its part is worth moving. */
const GIANT = 0.2;
const WRITES_PER_SECOND = 1000;
const READS_PER_SECOND = 500;
const MOVE_AT_MS = 2000;
const AFTER_MS = 3000;
const BATCH = 5000;

type Shard = { sql: SQL; port: string };
type Move = (from: Shard, to: Shard, part: number, router: PartRouter) => Promise<{ pauseMs?: number }>;

/** Three orders of moving one part to the other shard while its company keeps writing and reading. */
const ORDERS: Record<string, Move> = {
  async switchFirst(from, to, part, router) {
    router.switchTo(to.sql);
    await copy(from.sql, to.sql, part);
    return {};
  },
  async copyFirst(from, to, part, router) {
    await copy(from.sql, to.sql, part);
    router.switchTo(to.sql);
    return {};
  },
  async replicated(from, to, part, router) {
    await from.sql.unsafe(`CREATE PUBLICATION move FOR TABLE tasks WHERE (part = ${part}), marks`);
    await to.sql.unsafe(
      `CREATE SUBSCRIPTION move CONNECTION 'host=127.0.0.1 port=${from.port} user=postgres dbname=lab' PUBLICATION move`,
    );
    while ((await to.sql`SELECT 1 FROM pg_subscription_rel WHERE srsubstate <> 'r'`).length) await Bun.sleep(10);
    const paused = performance.now();
    router.pause();
    while (router.inFlight) await Bun.sleep(0.1);
    // Commits reach the subscriber in order, so the mark arrives after every write before it.
    // The shards commit without waiting for the disk, and only flushed changes are sent: this commit flushes.
    await from.sql.begin(async (tx) => {
      await tx`SET LOCAL synchronous_commit = on`;
      await tx`INSERT INTO marks VALUES (1)`;
    });
    while (!(await to.sql`SELECT 1 FROM marks WHERE id = 1`).length) await Bun.sleep(0.1);
    router.switchTo(to.sql);
    router.resume();
    const pauseMs = performance.now() - paused;
    await to.sql.unsafe("DROP SUBSCRIPTION move");
    return { pauseMs: Number(pauseMs.toFixed(1)) };
  },
};

export async function move(lab: Lab) {
  const out: Record<string, object> = {};
  for (const [order, steps] of Object.entries(ORDERS)) out[order] = await moveOnce(lab, steps);
  return out;
}

async function moveOnce(lab: Lab, steps: Move) {
  const companies = makeCompanies({ count: COMPANIES, tasks: TASKS, seed: 5, giant: GIANT });
  const part = partOf(1);
  const map = PartMap.even(2);
  const from = map.shardOf(part);
  const to = 1 - from;
  const cluster = await lab.cluster(2, { logical: true });
  try {
    await cluster.fill(companies, placedBy(map));
    const shard = (index: number): Shard => ({ sql: cluster.sql[index]!, port: new URL(cluster.urls[index]!).port });
    const inPart = companies.filter((company) => company.partOf(0) === part);
    const router = new PartRouter(cluster.sql[from]!);
    const traffic = new PartTraffic(router, inPart);
    const running = traffic.run();
    await Bun.sleep(MOVE_AT_MS);
    const started = performance.now();
    const { pauseMs } = await steps(shard(from), shard(to), part, router);
    const moveMs = Math.round(performance.now() - started);
    await Bun.sleep(AFTER_MS);
    const result = await traffic.stop(running);
    return {
      rowsInPart: inPart.reduce((sum, company) => sum + company.tasks, 0),
      companiesInPart: inPart.length,
      moveMs,
      pauseMs,
      lostWrites: await missing(cluster, to, traffic.acked),
      ...result,
      sharesCores: cluster.sharesCores,
    };
  } finally {
    await cluster.close();
  }
}

/** Sends the writes of one part to the shard that holds it, and can hold them back. */
class PartRouter {
  inFlight = 0;
  private gate: PromiseWithResolvers<void> | null = null;

  constructor(private shard: SQL) {}

  async write<T>(send: (sql: SQL) => Promise<T>): Promise<T> {
    while (this.gate) await this.gate.promise;
    this.inFlight++;
    try {
      return await send(this.shard);
    } finally {
      this.inFlight--;
    }
  }

  read<T>(send: (sql: SQL) => Promise<T>): Promise<T> {
    return send(this.shard);
  }

  switchTo(shard: SQL) {
    this.shard = shard;
  }

  pause() {
    this.gate = Promise.withResolvers();
  }

  resume() {
    this.gate?.resolve();
    this.gate = null;
  }
}

/** Writes to the part's companies by their size, and counts of the small ones' tasks. */
class PartTraffic {
  readonly acked: string[] = [];
  private readonly random = seeded(6);
  private readonly writes = new Histogram();
  private readonly reads = new Histogram();
  private readonly small: Company[];
  private readonly cumulative: number[] = [];
  private shortReads = 0;
  private errors = 0;
  private open = 0;
  private stopped = false;

  constructor(
    private readonly router: PartRouter,
    private readonly companies: Company[],
  ) {
    this.small = companies.filter((company) => company.id !== 1);
    companies.reduce((sum, { tasks }) => (this.cumulative.push(sum + tasks), sum + tasks), 0);
  }

  async run() {
    const perSecond = WRITES_PER_SECOND + READS_PER_SECOND;
    const start = performance.now();
    let sent = 0;
    while (!this.stopped) {
      const now = performance.now() - start;
      for (; (sent * 1000) / perSecond < now; sent++) void this.ask(start + (sent * 1000) / perSecond);
      await Bun.sleep(1);
    }
    for (let waited = 0; this.open && waited < 10_000; waited++) await Bun.sleep(1);
  }

  async stop(running: Promise<void>) {
    this.stopped = true;
    await running;
    const summary = (latency: Histogram) => ({
      done: latency.count,
      p50: latency.at(0.5),
      p99: latency.at(0.99),
      p999: latency.at(0.999),
    });
    return {
      writes: summary(this.writes),
      reads: summary(this.reads),
      shortReads: this.shortReads,
      errors: this.errors,
      unanswered: this.open,
    };
  }

  private async ask(due: number) {
    const write = this.random() < WRITES_PER_SECOND / (WRITES_PER_SECOND + READS_PER_SECOND);
    this.open++;
    try {
      if (write) await this.write();
      else await this.read();
      (write ? this.writes : this.reads).add(performance.now() - due);
    } catch {
      this.errors++;
    } finally {
      this.open--;
    }
  }

  private async write() {
    const company = this.pick();
    const id = String(1 + Math.floor(this.random() * 9e15));
    const project = Math.floor(this.random() * company.projects.length);
    await this.router.write(
      (sql) => sql`
        INSERT INTO tasks (id, company, part, project, title)
        VALUES (${id}::bigint, ${company.id}, ${company.partOf(project)}, ${project}, 'new task')`,
    );
    this.acked.push(id);
  }

  /** A count below the tasks the company started with means the shard asked does not hold them all yet. */
  private async read() {
    const company = this.small[Math.floor(this.random() * this.small.length)]!;
    const [{ n }] = await this.router.read((sql) => sql`SELECT count(*)::int AS n FROM tasks WHERE company = ${company.id}`);
    if (n < company.tasks) this.shortReads++;
  }

  private pick(): Company {
    const value = this.random() * this.cumulative.at(-1)!;
    return this.companies[this.cumulative.findIndex((sum) => sum > value)]!;
  }
}

/** Copies the part's rows in batches, in the order of their ids. */
async function copy(from: SQL, to: SQL, part: number) {
  let last = "-1";
  for (;;) {
    const rows: { id: string }[] = await from`
      SELECT id::text, company, part, project, title, done, created_at FROM tasks
      WHERE part = ${part} AND id > ${last}::bigint ORDER BY tasks.id LIMIT ${BATCH}`;
    if (!rows.length) return;
    await to`INSERT INTO tasks ${to(rows)} ON CONFLICT DO NOTHING`;
    last = rows.at(-1)!.id;
  }
}

/** Writes that were acknowledged and that the new shard does not hold. */
async function missing(cluster: Cluster, shard: number, ids: string[]) {
  const [{ n }] = await cluster.sql[shard]!`
    SELECT count(*)::int AS n FROM unnest(string_to_array(${ids.join(",")}, ',')::bigint[]) AS a(id)
    WHERE NOT EXISTS (SELECT 1 FROM tasks t WHERE t.id = a.id)`;
  return n;
}
