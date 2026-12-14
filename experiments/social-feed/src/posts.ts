import type { SQL } from "bun";
import { idAt, idsIn } from "./ids";

const DAY_MS = 86_400_000;
/** New posts in a normal feed: 200 accounts that write one post in five days. */
const POSTS_A_DAY = 40;

export interface Post {
  id: number;
  author: number;
  text: string;
}

/** What Postgres knows: the posts, and who follows whom. */
export class Posts {
  constructor(private readonly sql: SQL) {}

  /** Stores the post, and with it the work of adding it to the lists. */
  async add({ id, author, text }: Post): Promise<void> {
    await this.sql.begin(async (tx) => {
      await tx`INSERT INTO posts (id, author, text) VALUES (${id}, ${author}, ${text})`;
      await tx`
        INSERT INTO fan_out (post_id, author)
        SELECT ${id}, id FROM people WHERE id = ${author} AND NOT famous`;
    });
  }

  async remove(id: number): Promise<void> {
    await this.sql`UPDATE posts SET deleted = true WHERE id = ${id}`;
  }

  async byId(ids: number[]): Promise<Post[]> {
    const posts = await this.sql`
      SELECT id, author, text FROM posts
      WHERE id = ANY(${numbers(ids)}::bigint[]) AND NOT deleted`;
    return posts.map(toPost);
  }

  /**
   * Ids of the newest posts of these authors, newest first. Most authors wrote
   * nothing in the last days, so it looks there first and goes back only when
   * that is not enough.
   */
  async newest(authors: number[], before: number, limit: number): Promise<number[]> {
    const end = Math.min(before, idAt(Date.now() + DAY_MS));
    for (let days = limit / POSTS_A_DAY; ; days *= 8) {
      const from = Math.max(0, end - idsIn(days * DAY_MS));
      const ids = await this.between(authors, from, end, limit);
      if (ids.length === limit || from === 0) return ids;
    }
  }

  private async between(authors: number[], from: number, end: number, limit: number) {
    const rows = await this.sql`
      SELECT p.id FROM unnest(${numbers(authors)}::int[]) AS a (author)
      CROSS JOIN LATERAL (
        SELECT id FROM posts
        WHERE author = a.author AND id >= ${from}::bigint AND id < ${end}::bigint AND NOT deleted
        ORDER BY id DESC LIMIT ${limit}
      ) p
      ORDER BY p.id DESC LIMIT ${limit}`;
    return rows.map(({ id }: { id: string }) => Number(id));
  }

  /** The accounts this person follows, with the person, who sees their own posts too. */
  async following(person: number): Promise<number[]> {
    const rows = await this.sql`SELECT author FROM follows WHERE follower = ${person}`;
    return [person, ...rows.map(({ author }: { author: number }) => author)];
  }

  async follow(follower: number, author: number): Promise<void> {
    await this.sql`INSERT INTO follows VALUES (${follower}, ${author}) ON CONFLICT DO NOTHING`;
  }

  async unfollow(follower: number, author: number): Promise<void> {
    await this.sql`DELETE FROM follows WHERE follower = ${follower} AND author = ${author}`;
  }

  async famous(): Promise<Set<number>> {
    const rows = await this.sql`SELECT id FROM people WHERE famous`;
    return new Set(rows.map(({ id }: { id: number }) => id));
  }
}

/** Bun sends a plain array as text, so it goes out in the form that Postgres reads. */
export const numbers = (values: number[]) => `{${values.join(",")}}`;

const toPost = (row: { id: string; author: number; text: string }): Post => ({
  ...row,
  id: Number(row.id),
});
