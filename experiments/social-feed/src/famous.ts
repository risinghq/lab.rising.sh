import type { Posts } from "./posts";

/** Posts kept for each famous person: a page, and some in case a few are deleted. */
const NEWEST = 30;
const FRESH_MS = 1000;

interface Entry {
  until: number;
  ids: Promise<number[]>;
}

/** The newest posts of famous people, in the memory of each server. */
export class Famous {
  private readonly newest = new Map<number, Entry>();

  private constructor(
    private readonly posts: Posts,
    private people: Set<number>,
  ) {}

  static async open(posts: Posts): Promise<Famous> {
    return new Famous(posts, await posts.famous());
  }

  async refresh(): Promise<void> {
    this.people = await this.posts.famous();
  }

  among(authors: number[]): number[] {
    return authors.filter((author) => this.people.has(author));
  }

  /** The newest posts of these famous people, newest first for each of them. */
  async newestOf(authors: number[]): Promise<number[][]> {
    return Promise.all(authors.map((author) => this.newestOfOne(author)));
  }

  private newestOfOne(author: number): Promise<number[]> {
    const now = performance.now();
    const entry = this.newest.get(author);
    if (entry && entry.until > now) return entry.ids;
    const ids = this.posts.newest([author], Number.MAX_SAFE_INTEGER, NEWEST);
    this.newest.set(author, { until: now + FRESH_MS, ids });
    ids.catch(() => this.newest.delete(author));
    return ids;
  }
}
