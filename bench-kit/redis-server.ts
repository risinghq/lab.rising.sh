import { RedisClient } from "bun";
import { mkdirSync, rmSync } from "node:fs";
import { pinned } from "./machine";

const PORT = 16379;
const URL = `redis://127.0.0.1:${PORT}`;

/** A Redis server of the bench's own. It keeps its data in memory only. */
export class RedisServer {
  private constructor(
    private readonly process: Bun.Subprocess,
    private readonly directory: string,
    readonly client: RedisClient,
  ) {}

  static async start(directory: string, cpus: number[]): Promise<RedisServer> {
    mkdirSync(directory, { recursive: true });
    const command = `${Bun.env.REDIS_BIN ?? "redis-server"} --port ${PORT} --bind 127.0.0.1 --save --appendonly no --dir ${directory}`;
    const redis = Bun.spawn(pinned(cpus, command.split(" ")), {
      stdout: "ignore",
      stderr: "inherit",
    });
    // A bench that fails before it can stop the server must not leave it running.
    process.once("exit", () => redis.kill());
    const server = new RedisServer(redis, directory, new RedisClient(URL));
    for (let attempt = 0; attempt < 50; attempt++) {
      try {
        await server.client.ping();
        return server;
      } catch {
        await Bun.sleep(100);
      }
    }
    throw new Error("Redis did not start");
  }

  get url(): string {
    return URL;
  }

  get pid(): number {
    return this.process.pid;
  }

  async stop(): Promise<void> {
    this.client.close();
    this.process.kill();
    await this.process.exited;
    rmSync(this.directory, { recursive: true, force: true });
  }
}
