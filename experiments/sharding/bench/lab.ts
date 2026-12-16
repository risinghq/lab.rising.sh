import { shares, type Shares } from "@lab/bench-kit/machine";
import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { cpuTimeUs, family } from "@lab/bench-kit/usage";
import { SQL } from "bun";
import { mkdirSync, readFileSync } from "node:fs";
import type { Company } from "./companies";

const DATABASE = "lab";
const SCHEMA = new URL("../src/schema.sql", import.meta.url);
const FIRST_PORT = 15433;

export class Lab {
  /** One physical core for each shard, both of its threads. */
  readonly cores: number[][];

  private constructor(
    readonly directory: string,
    readonly cpus: Shares,
  ) {
    this.cores = coresOf(cpus.postgres);
  }

  static open(directory: string): Lab {
    mkdirSync(directory, { recursive: true });
    return new Lab(directory, shares());
  }

  /** CPUs that run the clients. */
  get clientCpus(): number[] {
    return [...this.cpus.app, ...this.cpus.load];
  }

  /** Shards that each run on a core of their own, while there are cores enough. */
  async cluster(count: number, { logical = false } = {}): Promise<Cluster> {
    const servers = await Promise.all(
      Array.from({ length: count }, (_, shard) =>
        PostgresServer.start({
          directory: `${this.directory}/shard-${shard}`,
          port: FIRST_PORT + shard,
          cpus: this.cores[shard % this.cores.length]!,
          config: {
            shared_buffers: Bun.env.SHARED_BUFFERS ?? "2GB",
            max_connections: 400,
            random_page_cost: 1.1,
            max_wal_size: "16GB",
            // The shards here share one disk. Apart, each would have its own, so no run waits for it.
            fsync: "off",
            synchronous_commit: "off",
            full_page_writes: "off",
            wal_level: logical ? "logical" : "replica",
          },
        }),
      ),
    );
    for (const server of servers)
      await server.query("postgres", (sql) => sql.unsafe(`CREATE DATABASE ${DATABASE}`));
    const schema = await Bun.file(SCHEMA).text();
    const clients = servers.map((server) => new SQL(server.url(DATABASE), { max: 16 }));
    for (const sql of clients) await sql.unsafe(schema);
    return new Cluster(servers, clients, count > this.cores.length);
  }
}

export class Cluster {
  constructor(
    readonly servers: PostgresServer[],
    readonly sql: SQL[],
    /** More shards than cores, so some share one. */
    readonly sharesCores: boolean,
  ) {}

  get urls(): string[] {
    return this.servers.map((server) => server.url(DATABASE));
  }

  /** The tasks of each company, made by each shard itself. */
  async fill(companies: Company[], shardOf: (company: Company, project: number) => number) {
    const rows = this.sql.map(() => ({ company: [] as number[], project: [] as number[], part: [] as number[], tasks: [] as number[] }));
    for (const company of companies)
      company.projects.forEach((tasks, project) => {
        if (!tasks) return;
        const shard = rows[shardOf(company, project)]!;
        shard.company.push(company.id);
        shard.project.push(project);
        shard.part.push(company.partOf(project));
        shard.tasks.push(tasks);
      });
    await Promise.all(
      this.sql.map(async (sql, shard) => {
        const { company, project, part, tasks } = rows[shard]!;
        await sql`
          INSERT INTO tasks (id, company, part, project, title, done, created_at)
          SELECT (random() * 9e18)::bigint, c, p, j, 'task ' || n, random() < 0.7, now() - n * interval '1 minute'
          FROM unnest(${company}::int[], ${part}::int[], ${project}::int[], ${tasks}::int[]) AS r(c, p, j, t),
            generate_series(1, t) AS n`;
        await sql`VACUUM ANALYZE tasks`;
      }),
    );
  }

  /** Ids of tasks that exist, with the shard that holds each. */
  async sampleIds(perShard: number): Promise<{ id: string; shard: number }[]> {
    const lists = await Promise.all(
      this.sql.map(
        (sql) => sql`SELECT id::text FROM tasks TABLESAMPLE BERNOULLI (5) LIMIT ${perShard}` as Promise<{ id: string }[]>,
      ),
    );
    return lists.flatMap((rows, shard) => rows.map(({ id }) => ({ id, shard })));
  }

  /** Processor time that each shard has used so far. */
  cpuUs(): number[] {
    return this.servers.map((server) => cpuTimeUs(family(server.pid)));
  }

  async close(): Promise<void> {
    await Promise.all(this.sql.map((sql) => sql.close()));
    await Promise.all(this.servers.map((server) => server.stop()));
  }
}

/** The CPUs grouped by the physical core they share. */
function coresOf(cpus: number[]): number[][] {
  const cores = new Map<string, number[]>();
  for (const cpu of cpus) {
    const core = readFileSync(`/sys/devices/system/cpu/cpu${cpu}/topology/core_id`, "utf8").trim();
    const socket = readFileSync(`/sys/devices/system/cpu/cpu${cpu}/topology/physical_package_id`, "utf8").trim();
    const key = `${socket}:${core}`;
    cores.set(key, [...(cores.get(key) ?? []), cpu]);
  }
  return [...cores.values()];
}
