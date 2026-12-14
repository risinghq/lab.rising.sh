import type { Link } from "./link";

/** Links this server opened lately, in its own memory. */
export class LocalCache {
  // A Map keeps insertion order, so its first key is the least recently used.
  private readonly entries = new Map<string, { link: Link; until: number }>();

  constructor(
    private readonly ttlMs: number,
    private readonly capacity: number,
  ) {}

  get(code: string, now: number): Link | undefined {
    const entry = this.entries.get(code);
    if (!entry) return undefined;
    this.entries.delete(code);
    if (entry.until <= now) return undefined;
    this.entries.set(code, entry);
    return entry.link;
  }

  put(code: string, link: Link, now: number): void {
    this.entries.delete(code);
    this.entries.set(code, { link, until: now + this.ttlMs });
    if (this.entries.size > this.capacity) {
      this.entries.delete(this.entries.keys().next().value!);
    }
  }
}
