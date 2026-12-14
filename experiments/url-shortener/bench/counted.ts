import type { Link, NewLink } from "../src/link";
import type { Cached, SharedCache } from "../src/shared-cache";
import type { LinkStore } from "../src/store";

/** What the whole fleet asked of the two shared systems. */
export class Counts {
  redisReads = 0;
  redisHits = 0;
  postgresReads = 0;
  postgresErrors = 0;
  leases = 0;
}

export class CountedStore implements LinkStore {
  constructor(
    private readonly inner: LinkStore,
    private readonly counts: Counts,
  ) {}

  insert(link: NewLink): Promise<boolean> {
    return this.inner.insert(link);
  }

  async find(code: string): Promise<Link | null> {
    this.counts.postgresReads++;
    try {
      return await this.inner.find(code);
    } catch (error) {
      this.counts.postgresErrors++;
      throw error;
    }
  }

  leaseBlock(): Promise<number> {
    this.counts.leases++;
    return this.inner.leaseBlock();
  }
}

export class CountedCache implements SharedCache {
  constructor(
    private readonly inner: SharedCache,
    private readonly counts: Counts,
  ) {}

  async get(code: string): Promise<Cached> {
    this.counts.redisReads++;
    const cached = await this.inner.get(code);
    if (cached !== undefined) this.counts.redisHits++;
    return cached;
  }

  putLink(code: string, link: Link, ttlMs: number): Promise<void> {
    return this.inner.putLink(code, link, ttlMs);
  }

  putMissing(code: string, ttlMs: number): Promise<void> {
    return this.inner.putMissing(code, ttlMs);
  }
}
