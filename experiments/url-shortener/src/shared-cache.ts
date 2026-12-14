import type { RedisClient } from "bun";
import type { Link } from "./link";

/** A link, a remembered "not found" (null), or nothing known (undefined). */
export type Cached = Link | null | undefined;

/**
 * The cache every server shares. It is never the source of truth, so no method
 * rejects: a failed read is "nothing known" and a failed write is dropped.
 */
export interface SharedCache {
  get(code: string): Promise<Cached>;
  putLink(code: string, link: Link, ttlMs: number): Promise<void>;
  /** Remembers "not found", unless the code already has an entry. */
  putMissing(code: string, ttlMs: number): Promise<void>;
}

const MISSING = "";

export class RedisCache implements SharedCache {
  failures = 0;

  constructor(
    private readonly redis: RedisClient,
    private readonly timeoutMs: number,
  ) {}

  async get(code: string): Promise<Cached> {
    const value = await this.attempt(this.redis.get(code));
    if (value === undefined || value === null) return undefined;
    return value === MISSING ? null : (JSON.parse(value) as Link);
  }

  async putLink(code: string, link: Link, ttlMs: number): Promise<void> {
    await this.attempt(this.redis.set(code, JSON.stringify(link), "PX", ttlMs));
  }

  async putMissing(code: string, ttlMs: number): Promise<void> {
    await this.attempt(this.redis.set(code, MISSING, "PX", String(ttlMs), "NX"));
  }

  private attempt<T>(reply: Promise<T>): Promise<T | undefined> {
    return new Promise((resolve) => {
      const fail = () => {
        this.failures++;
        resolve(undefined);
      };
      const timer = setTimeout(fail, this.timeoutMs);
      reply.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        () => {
          clearTimeout(timer);
          fail();
        },
      );
    });
  }
}
