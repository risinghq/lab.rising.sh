import { shares, type Shares } from "@lab/bench-kit/machine";
import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { Servers } from "@lab/bench-kit/servers";
import { SQL } from "bun";
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { APP_PORT, PUSH_PORT } from "./ports";
import { TELL } from "./settings";

const DATABASE = "parcels";
const SCHEMA = new URL("../src/schema.sql", import.meta.url);
const SERVER = new URL("../src/server.ts", import.meta.url);
const RELAY = new URL("../src/relay.ts", import.meta.url);
const PUSH = new URL("./push.ts", import.meta.url);
const DOWNLOAD_ATTEMPTS = 3;
/** Database connections for each server process. */
const SERVER_CONNECTIONS = 16;

/** How the scan service tells the customer: during the request, or through the outbox. */
export type Telling = "inline" | "outbox" | "none";

/** One Postgres on its own share of the machine. */
export class Lab {
  private constructor(
    readonly directory: string,
    readonly cpus: Shares,
    readonly postgres: PostgresServer,
    readonly sql: SQL,
  ) {}

  static async open(directory: string): Promise<Lab> {
    mkdirSync(directory, { recursive: true });
    const cpus = shares();
    const postgres = await PostgresServer.start({
      directory: `${directory}/postgres`,
      cpus: cpus.postgres,
      config: {
        shared_buffers: Bun.env.SHARED_BUFFERS ?? "4GB",
        max_wal_size: "16GB",
        max_connections: 300,
        random_page_cost: 1.1,
        fsync: Bun.env.FSYNC ?? "on",
      },
    });
    await postgres.query("postgres", (sql) => sql.unsafe(`CREATE DATABASE ${DATABASE}`));
    const sql = new SQL(postgres.url(DATABASE), { max: 16 });
    await sql.unsafe(await Bun.file(SCHEMA).text());
    return new Lab(directory, cpus, postgres, sql);
  }

  get url(): string {
    return this.postgres.url(DATABASE);
  }

  /** The scan service, one process for each CPU of the app share. */
  server(telling: Telling): Promise<Servers> {
    return Servers.start({
      main: SERVER,
      processes: this.cpus.app.length,
      cpus: this.cpus.app,
      settings: {
        port: APP_PORT,
        database: this.url,
        connections: SERVER_CONNECTIONS,
        telling,
        push: `http://127.0.0.1:${PUSH_PORT}/push`,
        timeoutMs: TELL.timeoutMs,
      },
    });
  }

  /** The process that sends what the outbox holds. */
  relay(): Promise<Servers> {
    return Servers.start({
      main: RELAY,
      processes: 1,
      cpus: this.cpus.app,
      settings: {
        database: this.url,
        push: `http://127.0.0.1:${PUSH_PORT}/push`,
        timeoutMs: TELL.timeoutMs,
        batch: TELL.relayBatch,
        leaseSeconds: TELL.leaseSeconds,
        retrySeconds: TELL.retrySeconds,
      },
    });
  }

  /** The stand-in for the service that sends a message to the customer's phone. */
  push(): Promise<Servers> {
    return Servers.start({
      main: PUSH,
      processes: 1,
      cpus: this.cpus.load,
      settings: { port: PUSH_PORT, pushMs: TELL.pushMs, failMs: TELL.failMs },
    });
  }

  /** A file kept in the bench directory, so a second run reads it from disk. */
  async download(url: string, name: string): Promise<string> {
    const file = `${this.directory}/${name}`;
    if (existsSync(file)) return Bun.file(file).text();
    for (let attempt = 1; attempt <= DOWNLOAD_ATTEMPTS; attempt++) {
      console.log(`downloading ${url}, attempt ${attempt}`);
      const curl = Bun.spawn(["curl", "-sL", "--fail", "-A", "lab-bench/1.0", "-o", `${file}.part`, url], {
        stderr: "inherit",
      });
      if ((await curl.exited) === 0) {
        renameSync(`${file}.part`, file);
        return Bun.file(file).text();
      }
    }
    throw new Error(`${url} failed ${DOWNLOAD_ATTEMPTS} times`);
  }

  async close(): Promise<void> {
    await this.sql.close();
    await this.postgres.stop();
  }
}
