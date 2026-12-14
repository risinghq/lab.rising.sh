import type { SQL } from "bun";
import { Batcher } from "./batcher";
import {
  FRONT_PAGE_SIZE,
  type Like,
  type NewPost,
  type Post,
  type PostSummary,
} from "./post";
import type { PostStore } from "./store";

/** How a like is stored, and where a page gets the number of likes. */
export type LikeMethod =
  /** Store only the like. Every page counts the likes of its posts. */
  | "count"
  /** Store the like and add one to the post, in one transaction per like. */
  | "counter"
  /** The same, with one transaction for all the likes that wait. */
  | "batched";

export class PostgresStore implements PostStore {
  private readonly likes;
  private readonly batcher = new Batcher((likes: Like[]) =>
    this.likeTogether(likes),
  );

  constructor(
    private readonly sql: SQL,
    private readonly method: LikeMethod,
  ) {
    this.likes =
      method === "count"
        ? sql`(SELECT count(*)::int FROM likes WHERE post_id = posts.id)`
        : sql`posts.likes`;
  }

  async newest(): Promise<PostSummary[]> {
    return this.sql`
      SELECT posts.id, title, summary, name AS author, ${this.likes} AS likes, published_at AS "publishedAt"
      FROM posts JOIN people ON people.id = author_id
      ORDER BY posts.id DESC LIMIT ${FRONT_PAGE_SIZE}`;
  }

  async find(id: number): Promise<Post | null> {
    const [post] = await this.sql`
      SELECT posts.id, title, summary, body, name AS author, ${this.likes} AS likes, published_at AS "publishedAt"
      FROM posts JOIN people ON people.id = author_id
      WHERE posts.id = ${id}`;
    return post ?? null;
  }

  async publish({ title, summary, body, authorId }: NewPost): Promise<number> {
    const [post] = await this.sql`
      INSERT INTO posts (title, summary, body, author_id) VALUES (${title}, ${summary}, ${body}, ${authorId})
      RETURNING id`;
    return post.id;
  }

  like(like: Like): Promise<boolean> {
    return this.method === "batched"
      ? this.batcher.add(like)
      : this.likeAlone(like);
  }

  private async likeAlone({ postId, personId }: Like): Promise<boolean> {
    const countIt = this
      .sql`, counted AS (UPDATE posts SET likes = likes + 1 FROM added WHERE id = post_id)`;
    const [post] = await this.sql`
      WITH added AS (
        INSERT INTO likes (post_id, person_id) SELECT id, ${personId}::int FROM posts WHERE id = ${postId}
        ON CONFLICT DO NOTHING RETURNING post_id
      )${this.method === "counter" ? countIt : this.sql``}
      SELECT id FROM posts WHERE id = ${postId}`;
    return post !== undefined;
  }

  private async likeTogether(likes: Like[]): Promise<boolean[]> {
    const postIds = this.sql.array(
      likes.map(({ postId }) => postId),
      "INTEGER",
    );
    const personIds = this.sql.array(
      likes.map(({ personId }) => personId),
      "INTEGER",
    );
    const posts: { id: number }[] = await this.sql.begin(async (tx) => {
      // Servers lock the posts in one order, so two batches cannot deadlock.
      const locked = await tx`
        SELECT id FROM posts WHERE id = ANY(${postIds}) ORDER BY id FOR NO KEY UPDATE`;
      await tx`
        WITH added AS (
          INSERT INTO likes (post_id, person_id)
          SELECT posts.id, person_id FROM unnest(${postIds}, ${personIds}) AS given (post_id, person_id)
          JOIN posts ON posts.id = given.post_id
          ON CONFLICT DO NOTHING RETURNING post_id
        )
        UPDATE posts SET likes = likes + added_likes
        FROM (SELECT post_id, count(*) AS added_likes FROM added GROUP BY post_id) AS counts
        WHERE id = post_id`;
      return locked;
    });
    const found = new Set(posts.map(({ id }) => id));
    return likes.map(({ postId }) => found.has(postId));
  }
}
