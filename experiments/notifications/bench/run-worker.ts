/** One worker process with the lines that the bench names. Someone may kill it. */
import { RedisClient, SQL } from "bun";
import { Allowances, type Allowance } from "../src/allowance";
import { Messages, type Job } from "../src/messages";
import type { Channel } from "../src/provider";
import { Places, Worker, type Patience } from "../src/worker";
import { ProviderClient } from "./provider";

export interface LineSettings {
  queue: string;
  channel: Channel;
  /** Lines with the same name share the places. */
  places: string;
  allowance: Allowance | null;
}

export interface WorkerSettings {
  database: string;
  redis: string;
  providers: Record<Channel, string>;
  patience: Patience;
  loanSeconds: number;
  /** How many calls at the same time each name may have. */
  places: Record<string, number>;
  lines: LineSettings[];
  /** Mistakes that the runs compare with our way. */
  mistake?: "a lent message collects" | "noted before the call";
}

class Mistaken extends Messages {
  constructor(
    private readonly all: SQL,
    private readonly mistake: WorkerSettings["mistake"],
  ) {
    super(all);
  }

  override async take(queue: string, most: number, loanSeconds: number): Promise<Job[]> {
    const jobs = await super.take(queue, most, loanSeconds);
    for (const { id } of jobs) {
      if (this.mistake === "noted before the call") await this.sent(id);
      // Fails when the next like was faster and has made a new message.
      else await this.all`UPDATE messages SET collecting = true WHERE id = ${id}::bigint`.catch(() => {});
    }
    return jobs;
  }
}

const settings: WorkerSettings = JSON.parse(Bun.env.SETTINGS!);
const sql = new SQL(settings.database, { max: 16 });
const redis = new RedisClient(settings.redis);
await Promise.all([sql`SELECT 1`, redis.connect()]);
const worker = new Worker(
  settings.mistake ? new Mistaken(sql, settings.mistake) : new Messages(sql),
  new Allowances(redis),
  { mail: new ProviderClient(settings.providers.mail), text: new ProviderClient(settings.providers.text) },
  settings.patience,
  settings.loanSeconds,
);
const places = new Map(Object.entries(settings.places).map(([name, size]) => [name, new Places(size)]));
process.send!("ready");
await Promise.all(settings.lines.map((line) => worker.run({ ...line, places: places.get(line.places)! })));
