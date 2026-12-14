import type { RedisClient } from "bun";
import type { Post, Posts } from "./posts";

const DELETED = "deleted";
const KEEP_SECONDS = 3600;

/** The posts themselves, from Redis and then from Postgres. */
export class Texts {
  constructor(
    private readonly redis: RedisClient,
    private readonly posts: Posts,
  ) {}

  /** In the order of the ids, without the deleted ones. */
  async byId(ids: number[]): Promise<Post[]> {
    if (!ids.length) return [];
    const cached = (await this.redis.send("MGET", ids.map(textOf))) as (string | null)[];
    const missing = ids.filter((_, i) => cached[i] === null);
    const loaded = new Map<number, Post>();
    if (missing.length) {
      for (const post of await this.posts.byId(missing)) loaded.set(post.id, post);
      await Promise.all([...loaded.values()].map((post) => this.fill(post)));
    }
    return ids.flatMap((id, i) => {
      const text = cached[i];
      if (text === DELETED) return [];
      const post = text ? (JSON.parse(text) as Post) : loaded.get(id);
      return post ? [post] : [];
    });
  }

  /** The mark outlives any copy that was read from Postgres before the post was deleted. */
  async remove(id: number): Promise<void> {
    await this.redis.send("SET", [textOf(id), DELETED, "EX", String(2 * KEEP_SECONDS)]);
  }

  /** Writes only where nothing is, so it cannot replace the mark of a deleted post. */
  private fill(post: Post): Promise<unknown> {
    return this.redis.send("SET", [
      textOf(post.id),
      JSON.stringify(post),
      "NX",
      "EX",
      String(KEEP_SECONDS),
    ]);
  }
}

export const textOf = (id: number) => `post:${id}`;
