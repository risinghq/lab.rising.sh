import type { Database } from "bun:sqlite";
import { Batcher } from "./batcher";
import {
  FRONT_PAGE_SIZE,
  type Like,
  type NewPost,
  type Post,
  type PostSummary,
} from "./post";
import type { PostStore } from "./store";

export const SQLITE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS people (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    likes INTEGER NOT NULL DEFAULT 0,
    published_at TEXT NOT NULL DEFAULT (strftime('%FT%TZ')),
    author_id INTEGER NOT NULL REFERENCES people,
    body TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS likes (
    post_id INTEGER NOT NULL REFERENCES posts,
    person_id INTEGER NOT NULL,
    PRIMARY KEY (post_id, person_id)
  ) WITHOUT ROWID;
`;

const SUMMARY = `posts.id, title, summary, name AS author, likes, published_at AS publishedAt`;
const FROM = `FROM posts JOIN people ON people.id = author_id`;

/** The database inside the server's own process. Reads and writes run on its one thread. */
export class SqliteStore implements PostStore {
  private readonly newestPosts;
  private readonly post;
  private readonly addPost;
  private readonly postExists;
  private readonly addLike;
  private readonly countLike;
  private readonly batcher = new Batcher(async (likes: Like[]) =>
    this.likeTogether(likes),
  );
  private readonly likeTogether: (likes: Like[]) => boolean[];

  constructor(db: Database) {
    this.newestPosts = db.query<PostSummary, []>(
      `SELECT ${SUMMARY} ${FROM} ORDER BY posts.id DESC LIMIT ${FRONT_PAGE_SIZE}`,
    );
    this.post = db.query<Post, [number]>(
      `SELECT ${SUMMARY}, body ${FROM} WHERE posts.id = ?`,
    );
    this.addPost = db.query<{ id: number }, [string, string, string, number]>(
      `INSERT INTO posts (title, summary, body, author_id) VALUES (?, ?, ?, ?) RETURNING id`,
    );
    this.postExists = db.query<object, [number]>(
      `SELECT 1 FROM posts WHERE id = ?`,
    );
    this.addLike = db.query<unknown, [number, number]>(
      `INSERT INTO likes VALUES (?, ?) ON CONFLICT DO NOTHING`,
    );
    this.countLike = db.query<unknown, [number]>(
      `UPDATE posts SET likes = likes + 1 WHERE id = ?`,
    );
    this.likeTogether = db.transaction((likes: Like[]) =>
      likes.map((like) => this.likeOne(like)),
    );
  }

  async newest(): Promise<PostSummary[]> {
    return this.newestPosts.all();
  }

  async find(id: number): Promise<Post | null> {
    return this.post.get(id);
  }

  async publish({ title, summary, body, authorId }: NewPost): Promise<number> {
    return this.addPost.get(title, summary, body, authorId)!.id;
  }

  like(like: Like): Promise<boolean> {
    return this.batcher.add(like);
  }

  private likeOne({ postId, personId }: Like): boolean {
    if (!this.postExists.get(postId)) return false;
    if (this.addLike.run(postId, personId).changes) this.countLike.run(postId);
    return true;
  }
}
