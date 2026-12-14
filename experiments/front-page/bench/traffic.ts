import { seeded } from "@lab/bench-kit/random";
import { FRONT_PAGE_SIZE } from "../src/post";
import { signToken } from "../src/token";
import { PEOPLE, SEED_LIKERS } from "./seed-posts";
import { SECRET } from "./server-address";

/** A person reads for this long before opening the next page. */
export const SECONDS_PER_PAGE = 25;
/** A person likes one post for this many pages opened. */
export const PAGES_PER_LIKE = 15;
/** The share of opened posts that are no longer on the front page. */
const OLDER_POSTS = 0.1;
/** A new post is on every kept front page by then. */
const SEEN_AFTER_SECONDS = 2;

/** The post at the top of the front page when the load starts, and how often a new one replaces it. */
export interface Newest {
  post: number;
  /** In seconds. */
  publishEvery: number | null;
}

export function newestPostAt(
  elapsedMs: number,
  { post, publishEvery }: Newest,
): number {
  if (!publishEvery) return post;
  const published = Math.floor(
    (elapsedMs / 1000 - SEEN_AFTER_SECONDS) / publishEvery,
  );
  return post + Math.max(0, published);
}

export const requestsPerSecond = (people: number) =>
  Math.round((people / SECONDS_PER_PAGE) * (1 + 1 / PAGES_PER_LIKE));

export const peopleOnline = (perSecond: number) =>
  Math.round((perSecond * SECONDS_PER_PAGE) / (1 + 1 / PAGES_PER_LIKE));

const FRONT_PAGE = get("/posts");

/** Makes the requests that people reading the site would send. */
export class Traffic {
  private readonly random: () => number;

  constructor(seed: number) {
    this.random = seeded(seed);
  }

  /** The next request, when `newest` is the id of the post at the top of the front page. */
  next(newest: number): Buffer {
    if (this.random() < 1 / (PAGES_PER_LIKE + 1))
      return this.like(this.postOnFrontPage(newest));
    if (this.random() < 0.5) return FRONT_PAGE;
    return get(
      `/posts/${this.random() < OLDER_POSTS ? this.olderPost(newest) : this.postOnFrontPage(newest)}`,
    );
  }

  /** The post at place r gets attention in proportion to 1/r. */
  private postOnFrontPage(newest: number): number {
    let left = this.random() * TOTAL_ATTENTION;
    const place = ATTENTION.findIndex((share) => (left -= share) <= 0);
    return newest - Math.max(0, place);
  }

  private olderPost(newest: number): number {
    return 1 + Math.floor(this.random() * (newest - FRONT_PAGE_SIZE));
  }

  private like(postId: number): Buffer {
    const personId =
      SEED_LIKERS + 1 + Math.floor(this.random() * (PEOPLE - SEED_LIKERS));
    const token = signToken(personId, SECRET);
    return Buffer.from(
      `PUT /posts/${postId}/like HTTP/1.1\r\nHost: site\r\nAuthorization: Bearer ${token}\r\nContent-Length: 0\r\n\r\n`,
    );
  }
}

const ATTENTION = Array.from(
  { length: FRONT_PAGE_SIZE },
  (_, i) => 1 / (i + 1),
);
const TOTAL_ATTENTION = ATTENTION.reduce((total, share) => total + share, 0);

function get(path: string): Buffer {
  return Buffer.from(
    `GET ${path} HTTP/1.1\r\nHost: site\r\nAccept-Encoding: gzip, zstd\r\n\r\n`,
  );
}
