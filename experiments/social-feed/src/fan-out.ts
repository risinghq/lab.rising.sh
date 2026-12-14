import type { SQL } from "bun";
import type { Lists } from "./lists";

const JOBS = 20;

export interface FanOutOptions {
  /** Followers served for one post before the next post has its turn. */
  followers: number;
  /** A post that is not done goes behind the others, or stays in front of them. */
  takesTurns: boolean;
}

interface Job {
  post_id: string;
  author: number;
  done_to: number;
}

/** Adds posts to the lists of the followers. */
export class FanOut {
  constructor(
    private readonly sql: SQL,
    private readonly lists: Lists,
    private readonly options: FanOutOptions,
  ) {}

  /**
   * Takes some posts and gives each to its next followers. The rows stay locked
   * until then, so the posts of a worker that stops are free again at once.
   */
  async round(): Promise<number> {
    return this.sql.begin(async (tx) => {
      const jobs: Job[] = await tx`
        SELECT post_id, author, done_to FROM fan_out
        ORDER BY turn LIMIT ${JOBS} FOR UPDATE SKIP LOCKED`;
      await Promise.all(jobs.map((job) => this.serve(tx, job)));
      return jobs.length;
    });
  }

  private async serve(tx: SQL, { post_id, author, done_to }: Job): Promise<void> {
    const { followers, takesTurns } = this.options;
    const rows: { follower: number }[] = await tx`
      SELECT follower FROM follows WHERE author = ${author} AND follower > ${done_to}
      ORDER BY follower LIMIT ${followers}`;
    const people = rows.map(({ follower }) => follower);
    if (done_to === 0) people.push(author);
    await this.lists.push(Number(post_id), people);
    if (rows.length < followers) await this.end(tx, post_id);
    else if (takesTurns)
      await tx`
        UPDATE fan_out SET done_to = ${rows.at(-1)!.follower}, turn = nextval('turns')
        WHERE post_id = ${post_id}`;
    else
      await tx`UPDATE fan_out SET done_to = ${rows.at(-1)!.follower} WHERE post_id = ${post_id}`;
  }

  private async end(tx: SQL, post: string): Promise<void> {
    await tx`DELETE FROM fan_out WHERE post_id = ${post}`;
    await tx`UPDATE posts SET in_lists_at = clock_timestamp() WHERE id = ${post}`;
  }
}
