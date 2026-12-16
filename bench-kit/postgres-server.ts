import { SQL } from "bun";
import { chownSync, mkdirSync, rmSync } from "node:fs";
import { pinned } from "./machine";

const BIN = Bun.env.POSTGRES_BIN ?? "/usr/lib/postgresql/18/bin";
/**
 * From 32768 up, Linux gives ports to outgoing connections, and a closed one
 * keeps its port for a minute. A server started after a big load finds it taken.
 */
const DEFAULT_PORT = 15433;

export interface PostgresOptions {
  /** Emptied at the start and removed at the end. */
  directory: string;
  /** A second server at the same time needs a port of its own, below 32768. */
  port?: number;
  cpus: number[];
  config?: Record<string, string | number>;
  /** Starts as a streaming copy of the server on this port instead of an empty one. */
  copyOf?: { port: number };
}

/** A Postgres 18 server of the bench's own. */
export class PostgresServer {
  private constructor(
    private readonly process: Bun.Subprocess,
    private readonly directory: string,
    readonly port: number,
  ) {}

  static async start({
    directory,
    port = DEFAULT_PORT,
    cpus,
    config,
    copyOf,
  }: PostgresOptions): Promise<PostgresServer> {
    rmSync(directory, { recursive: true, force: true });
    // Postgres refuses a data directory that others may read.
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const asOwner = ownerOf(directory);
    const made = Bun.spawnSync([
      ...asOwner,
      ...(copyOf
        ? [
            `${BIN}/pg_basebackup`,
            "-D",
            directory,
            "-h",
            "127.0.0.1",
            "-p",
            String(copyOf.port),
            "-U",
            "postgres",
            "-X",
            "stream",
            "-R",
            // The default spread checkpoint can hold the copy back for minutes.
            "--checkpoint=fast",
          ]
        : [`${BIN}/initdb`, "-D", directory, "-U", "postgres", "-A", "trust"]),
    ]);
    if (!made.success) throw new Error(made.stderr.toString());

    const options = Object.entries({
      port,
      listen_addresses: "127.0.0.1",
      unix_socket_directories: "",
      ...config,
    }).flatMap(([name, value]) => ["-c", `${name}=${value}`]);
    const command = pinned(cpus, [
      ...asOwner,
      `${BIN}/postgres`,
      "-D",
      directory,
      ...options,
    ]);
    const server = new PostgresServer(
      Bun.spawn(command, { stdout: "ignore", stderr: logOf(directory) }),
      directory,
      port,
    );
    // A bench that fails before it can stop the server must not leave it running.
    process.once("exit", () => server.process.kill("SIGINT"));
    await server.ready();
    return server;
  }

  get pid(): number {
    return this.process.pid;
  }

  url(database: string): string {
    return `postgres://postgres@127.0.0.1:${this.port}/${database}`;
  }

  /** Runs one piece of work on a connection of its own. */
  async query<T>(database: string, work: (sql: SQL) => Promise<T>): Promise<T> {
    const sql = new SQL(this.url(database), { max: 1 });
    try {
      return await work(sql);
    } finally {
      await sql.close();
    }
  }

  async stop(): Promise<void> {
    this.process.kill("SIGINT");
    await this.process.exited;
    rmSync(this.directory, { recursive: true, force: true });
  }

  private async ready(): Promise<void> {
    for (let attempt = 0; attempt < 60; attempt++) {
      if (this.process.exitCode !== null) break;
      try {
        await this.query("postgres", (sql) => sql`SELECT 1`);
        return;
      } catch {
        await Bun.sleep(500);
      }
    }
    const log = await logOf(this.directory).text();
    throw new Error(`Postgres did not start:\n${log}`);
  }
}

/** What Postgres itself says. */
function logOf(directory: string): Bun.BunFile {
  return Bun.file(`${directory}/server.log`);
}

/** Postgres refuses to run as root, so root hands it to the user its package made. */
function ownerOf(directory: string): string[] {
  if (process.getuid!() !== 0) return [];
  const [uid, gid] = ["-u", "-g"].map((flag) =>
    Number(Bun.spawnSync(["id", flag, "postgres"]).stdout.toString()),
  );
  chownSync(directory, uid!, gid!);
  return ["setpriv", `--reuid=${uid}`, `--regid=${gid}`, "--clear-groups"];
}
