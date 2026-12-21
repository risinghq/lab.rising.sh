import { shares, type Shares } from "@lab/bench-kit/machine";
import { RedisServer } from "@lab/bench-kit/redis-server";

/** The fleet of the lesson. */
export const FLEET = 30;
export const KEYS = Number(Bun.env.KEYS ?? 1_000_000);
/** 100 requests at once, and 100 a minute after that. */
const FREE = { capacity: 100, rate: 100 / 60 };
/** 10 downloads of the history a minute. */
const HISTORY = { capacity: 10, rate: 10 / 60 };
export const PLAN = { all: FREE, history: HISTORY };

/** Redis on a third of the machine, and the gateways on the rest. */
export class Lab {
  private constructor(
    readonly cpus: Shares,
    readonly directory: string,
    public redis: RedisServer,
  ) {}

  static async open(directory: string): Promise<Lab> {
    const cpus = shares();
    return new Lab(cpus, directory, await RedisServer.start(directory, cpus.postgres));
  }

  get gatewayCpus(): number[] {
    return [...this.cpus.app, ...this.cpus.load];
  }

  async clear(): Promise<void> {
    await this.redis.client.send("FLUSHALL", []);
  }

  async startAgain(): Promise<void> {
    this.redis = await RedisServer.start(this.directory, this.cpus.postgres);
  }

  close(): Promise<void> {
    return this.redis.stop();
  }
}
