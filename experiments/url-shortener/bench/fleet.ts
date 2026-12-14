import { RedisClient, SQL } from "bun";
import { CodeSource } from "../src/codes";
import type { Link } from "../src/link";
import { Links } from "../src/links";
import { LocalCache } from "../src/local-cache";
import { ReadCap } from "../src/read-cap";
import { Server } from "../src/server";
import { RedisCache } from "../src/shared-cache";
import { shuffler } from "../src/shuffle";
import { PostgresLinks } from "../src/store";
import { postgresUrl, redisUrl } from "./containers";
import { CountedCache, CountedStore, Counts } from "./counted";

export const ORIGIN = "http://sho.rt";
export const shuffle = shuffler("bench");

const DAY_MS = 86_400_000;

/** Keeps an entry for a day, whether or not its link expires first. */
export const keepForADay = () => DAY_MS;

/** Ends the entry when its link expires. */
export const endAtExpiry = (link: Link, now: number) =>
  Math.min(DAY_MS, (link.expiresAt ?? Infinity) - now);

export interface FleetOptions {
  servers?: number;
  /** Connections one server keeps to Postgres. */
  connections?: number;
  /** Postgres reads one server may run at once. As many as its connections, if not given. */
  readCap?: number;
  redisTimeoutMs?: number;
  sharedTtl?: (link: Link, now: number) => number;
}

interface Copy {
  server: Server;
  cache: RedisCache;
  close: () => Promise<void>;
}

/** Copies of the service in this process, each with its own connections. */
export class Fleet {
  private constructor(
    private readonly copies: Copy[],
    readonly counts: Counts,
  ) {}

  static async start(options: FleetOptions = {}): Promise<Fleet> {
    const counts = new Counts();
    const copies = Array.from({ length: options.servers ?? 20 }, () => copy(options, counts));
    return new Fleet(await Promise.all(copies), counts);
  }

  get servers(): Server[] {
    return this.copies.map(({ server }) => server);
  }

  get redisFailures(): number {
    return this.copies.reduce((sum, { cache }) => sum + cache.failures, 0);
  }

  async stop(): Promise<void> {
    await Promise.all(this.copies.map(({ close }) => close()));
  }
}

async function copy(options: FleetOptions, counts: Counts): Promise<Copy> {
  const { connections = 4, readCap = connections, redisTimeoutMs = 50 } = options;
  const sql = new SQL(postgresUrl, { max: connections, connectionTimeout: 5 });
  await openAll(sql, connections);
  const redis = new RedisClient(redisUrl, { enableOfflineQueue: false });
  await redis.connect();

  const cache = new RedisCache(redis, redisTimeoutMs);
  const store = new CountedStore(new PostgresLinks(sql), counts);
  const links = new Links({
    store,
    shared: new CountedCache(cache, counts),
    local: new LocalCache(5000, 10_000),
    codes: new CodeSource(() => store.leaseBlock(), shuffle),
    reads: new ReadCap(readCap),
    now: Date.now,
    sharedTtl: options.sharedTtl ?? keepForADay,
  });
  const creatorOf = (request: Request) => request.headers.get("authorization");
  return {
    server: new Server({ links, now: Date.now, creatorOf, origin: ORIGIN }),
    cache,
    close: async () => {
      redis.close();
      await sql.close({ timeout: 0 });
    },
  };
}

// Opens the whole pool before the first request. Postgres may refuse some of
// them, and that server then starts with fewer.
async function openAll(sql: SQL, connections: number): Promise<void> {
  const waits = Array.from({ length: connections }, () => sql`SELECT pg_sleep(0.1)`);
  await Promise.allSettled(waits);
}
