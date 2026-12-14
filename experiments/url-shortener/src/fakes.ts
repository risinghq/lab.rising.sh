import { BLOCK_SIZE, CodeSource } from "./codes";
import type { Link, NewLink } from "./link";
import { Links } from "./links";
import { LocalCache } from "./local-cache";
import { ReadCap } from "./read-cap";
import { Server } from "./server";
import type { Cached, SharedCache } from "./shared-cache";
import type { LinkStore } from "./store";

/** Postgres for tests: one Map, a count of reads, and a way to slow one down. */
export class MemoryLinks implements LinkStore {
  readonly rows = new Map<string, NewLink>();
  reads = 0;
  /** Delays the answer of a read that has already looked at the rows. */
  beforeAnswer: () => Promise<void> = async () => {};
  private nextBlock = 1;

  async insert(link: NewLink): Promise<boolean> {
    if (this.rows.has(link.code)) return false;
    this.rows.set(link.code, link);
    return true;
  }

  async find(code: string): Promise<Link | null> {
    this.reads++;
    const row = this.rows.get(code);
    await this.beforeAnswer();
    return row ? { url: row.url, expiresAt: row.expiresAt } : null;
  }

  async leaseBlock(): Promise<number> {
    const start = this.nextBlock;
    this.nextBlock += BLOCK_SIZE;
    return start;
  }
}

/** Redis for tests. `down` makes it behave as a server that never answers. */
export class MemoryCache implements SharedCache {
  down = false;
  private readonly entries = new Map<string, { value: Link | null; until: number }>();

  constructor(private readonly now: () => number) {}

  async get(code: string): Promise<Cached> {
    const entry = this.entries.get(code);
    return this.down || !entry || entry.until <= this.now() ? undefined : entry.value;
  }

  async putLink(code: string, link: Link, ttlMs: number): Promise<void> {
    if (!this.down) this.entries.set(code, { value: link, until: this.now() + ttlMs });
  }

  async putMissing(code: string, ttlMs: number): Promise<void> {
    if (this.down || (await this.get(code)) !== undefined) return;
    this.entries.set(code, { value: null, until: this.now() + ttlMs });
  }
}

/** Servers that share one database, one cache and one clock. */
export function fleet(servers = 1) {
  const clock = { now: Date.parse("2026-01-01T00:00:00Z") };
  const now = () => clock.now;
  const store = new MemoryLinks();
  const shared = new MemoryCache(now);
  const copies = Array.from({ length: servers }, () => {
    const links = new Links({
      store,
      shared,
      local: new LocalCache(5000, 100),
      codes: new CodeSource(() => store.leaseBlock(), (value) => value),
      reads: new ReadCap(4),
      now,
      sharedTtl: () => 86_400_000,
    });
    const creatorOf = (request: Request) => request.headers.get("authorization");
    return new Server({ links, now, creatorOf, origin: "https://sho.rt" });
  });
  return { clock, store, shared, servers: copies };
}
