import { shares, type Shares } from "@lab/bench-kit/machine";
import { RedisServer } from "@lab/bench-kit/redis-server";
import { mkdirSync } from "node:fs";

/** An empty Redis on a CPU of its own. The servers and the viewers get a third of the machine each. */
export class Lab {
  private constructor(
    readonly cpus: Shares,
    readonly redis: RedisServer,
  ) {}

  static async open(directory: string): Promise<Lab> {
    mkdirSync(directory, { recursive: true });
    const cpus = shares();
    const redis = await RedisServer.start(`${directory}/redis`, cpus.postgres.slice(0, 1));
    return new Lab(cpus, redis);
  }

  close(): Promise<void> {
    return this.redis.stop();
  }
}
