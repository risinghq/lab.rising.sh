import type { Like, NewPost, Post, PostSummary } from "./post";

/** Where posts and likes are kept. Every write is on disk before it resolves. */
export interface PostStore {
  newest(): Promise<PostSummary[]>;
  find(id: number): Promise<Post | null>;
  publish(post: NewPost): Promise<number>;
  /** Likes a post once per person. Resolves to false when there is no such post. */
  like(like: Like): Promise<boolean>;
}
