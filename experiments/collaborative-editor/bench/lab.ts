import { type Shares, shares } from "@lab/bench-kit/machine";
import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { Servers } from "@lab/bench-kit/servers";
import { SQL } from "bun";
import { type Change, growth } from "../src/change";
import { PostgresStore } from "../src/postgres-store";
import type { Settings } from "../src/settings";
import { PORT } from "./server-address";
import { readTrace, type Trace } from "./trace";

const MAIN = new URL("../src/main.ts", import.meta.url);
const SCHEMA = new URL("../src/schema.sql", import.meta.url);
const DATABASE = "postgres";
const ROWS_AT_ONCE = 10_000;
const IN_MEMORY = {
  directory: "/dev/shm/collaborative-editor-bench",
  port: 15434,
};

/** What every run works with: a log in Postgres, a recorded paper, and servers on request. */
export class Lab {
  private constructor(
    readonly cpus: Shares,
    readonly postgres: PostgresServer,
    readonly sql: SQL,
    readonly trace: Trace,
  ) {}

  static async open(directory: string): Promise<Lab> {
    const trace = await readTrace(directory);
    return Lab.start(trace, { directory: `${directory}/postgres` });
  }

  private static async start(
    trace: Trace,
    place: { directory: string; port?: number },
  ): Promise<Lab> {
    const cpus = shares();
    const postgres = await PostgresServer.start({
      ...place,
      cpus: cpus.postgres,
      config: { shared_buffers: "1GB", max_wal_size: "8GB" },
    });
    const sql = new SQL(postgres.url(DATABASE), { max: 4 });
    await sql.unsafe(await Bun.file(SCHEMA).text());
    return new Lab(cpus, postgres, sql, trace);
  }

  /** The same work with the log on the disk, and then in memory, where no write waits for a disk. */
  async diskAndMemory<T>(
    work: (lab: Lab) => Promise<T>,
  ): Promise<{ disk: T; memory: T }> {
    console.log("  on the disk");
    const disk = await work(this);
    const inMemory = await Lab.start(this.trace, IN_MEMORY);
    try {
      console.log("  in memory");
      return { disk, memory: await work(inMemory) };
    } finally {
      await inMemory.close();
    }
  }

  /** A second log beside this one, as another region has. */
  another(place: { directory: string; port: number }): Promise<Lab> {
    return Lab.start(this.trace, place);
  }

  get database(): string {
    return this.postgres.url(DATABASE);
  }

  /** One server process, as a document has one owner. */
  startServer({
    tickMs = 50,
    port = PORT,
    database = this.database,
  }: Partial<
    Pick<Settings, "tickMs" | "port" | "database">
  > = {}): Promise<Servers> {
    const settings: Settings = {
      port,
      tickMs,
      database,
      connections: 8,
      snapshotEvery: 1000,
    };
    return Servers.start({
      main: MAIN,
      processes: 1,
      cpus: this.cpus.app,
      settings,
    });
  }

  /** New documents with one text, and no edits. */
  async createDocuments(count: number, text: string): Promise<number[]> {
    const rows: { id: number }[] = await this.sql`
      WITH made AS (
        INSERT INTO documents (created_at) SELECT now() FROM generate_series(1, ${count}) RETURNING id)
      INSERT INTO snapshots (document_id, version, text) SELECT id, 0, ${text} FROM made
      RETURNING document_id::int AS id`;
    return rows.map(({ id }) => id);
  }

  /** A document with these edits in the log, all after its snapshot. */
  async createEdited(text: string, changes: Change[]): Promise<number> {
    const [documentId] = (await this.createDocuments(1, text)) as [number];
    const store = new PostgresStore(this.sql);
    const session = crypto.randomUUID();
    let { length } = text;
    for (let from = 0; from < changes.length; from += ROWS_AT_ONCE) {
      const edits = changes
        .slice(from, from + ROWS_AT_ONCE)
        .map((change, i) => ({
          documentId,
          version: from + i + 1,
          session,
          change,
          length: (length += growth(change)),
        }));
      if (!(await store.append(edits)))
        throw new Error("The log refused the paper");
    }
    return documentId;
  }

  /** As a server does every thousand edits. The log keeps the edits. */
  saveSnapshot(documentId: number): Promise<void> {
    return new PostgresStore(this.sql).saveSnapshot(documentId);
  }

  /** How many edits these documents have, and how many writes stored them. */
  async writes(
    documents: number[],
  ): Promise<{ edits: number; writes: number }> {
    const ids = this.sql.array(documents, "BIGINT" as "INTEGER");
    // All rows of one transaction have the same time.
    const [row] = await this.sql`
      SELECT count(*)::int AS edits, count(DISTINCT stored_at)::int AS writes
      FROM edits WHERE document_id = ANY(${ids})`;
    return row;
  }

  async close(): Promise<void> {
    await this.sql.close();
    await this.postgres.stop();
  }
}
