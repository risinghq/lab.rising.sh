import { RedisClient } from "bun";
import { mkdirSync, rmSync } from "node:fs";
import { pinned } from "./machine";

const PORT = 16379;
const urlOf = (port: number) => `redis://127.0.0.1:${port}`;

/** A Redis server of the bench's own. It keeps its data in memory only. */
export class RedisServer {
  private process!: Bun.Subprocess;

  private constructor(
    private readonly directory: string,
    private readonly cpus: number[],
    private readonly port: number,
    readonly client: RedisClient,
  ) {}

  static async start(
    directory: string,
    cpus: number[],
    port = PORT,
  ): Promise<RedisServer> {
    mkdirSync(directory, { recursive: true });
    const client = new RedisClient(urlOf(port), { maxRetries: 1_000_000 });
    const server = new RedisServer(directory, cpus, port, client);
    // A bench that fails before it can stop the server must not leave it running.
    process.once("exit", () => server.process.kill());
    await server.run();
    return server;
  }

  get url(): string {
    return urlOf(this.port);
  }

  get pid(): number {
    return this.process.pid;
  }

  /** Starts Redis, or starts it again after `crash`. */
  async run(): Promise<void> {
    const command = `${Bun.env.REDIS_BIN ?? "redis-server"} --port ${this.port} --bind 127.0.0.1 --save --appendonly no --dir ${this.directory}`;
    this.process = Bun.spawn(pinned(this.cpus, command.split(" ")), {
      stdout: "ignore",
      stderr: "inherit",
    });
    for (let attempt = 0; attempt < 50; attempt++) {
      try {
        await this.client.ping();
        return;
      } catch {
        await Bun.sleep(100);
      }
    }
    throw new Error("Redis did not start");
  }

  /** Ends Redis at once. Everything in it is gone. */
  async crash(): Promise<void> {
    this.process.kill("SIGKILL");
    await this.process.exited;
  }

  async stop(): Promise<void> {
    this.client.close();
    this.process.kill();
    await this.process.exited;
    rmSync(this.directory, { recursive: true, force: true });
  }
}
