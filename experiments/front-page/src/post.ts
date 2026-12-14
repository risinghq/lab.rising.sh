/** A post as the front page lists it. */
export interface PostSummary {
  id: number;
  title: string;
  summary: string;
  author: string;
  likes: number;
  publishedAt: string;
}

/** A post as its own page shows it. */
export interface Post extends PostSummary {
  body: string;
}

export interface NewPost {
  title: string;
  summary: string;
  body: string;
  authorId: number;
}

export interface Like {
  postId: number;
  personId: number;
}

export const FRONT_PAGE_SIZE = 20;
