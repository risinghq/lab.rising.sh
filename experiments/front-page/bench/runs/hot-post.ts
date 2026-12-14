import { SQL } from "bun";
import type { LikeMethod } from "../../src/postgres-store";
import { PostgresStore } from "../../src/postgres-store";
import type { Lab } from "../lab";
import { POSTS, SEED_LIKERS } from "../seed-posts";

const SECONDS = 5;
const CONNECTIONS = 64;
/** People who like at the same time. Each sends the next like when the last is stored. */
const AT_ONCE = 1000;

/** Likes a second that one post can take, and that twenty posts can take. */
export async function hotPost(lab: Lab) {
  const results: Record<string, { onePost: number; twentyPosts: number }> = {};
  for (const method of ["count", "counter", "batched"] as const) {
    results[method] = {
      onePost: await likesPerSecond(lab, method, 1),
      twentyPosts: await likesPerSecond(lab, method, 20),
    };
    console.log(`  ${method} ${JSON.stringify(results[method])}`);
  }
  return results;
}

async function likesPerSecond(
  lab: Lab,
  method: LikeMethod,
  posts: number,
): Promise<number> {
  const sql = new SQL(await lab.postgres.copy("popular"), { max: CONNECTIONS });
  const store = new PostgresStore(sql, method);
  const end = performance.now() + SECONDS * 1000;
  let likes = 0;
  const people = Array.from({ length: AT_ONCE }, async () => {
    while (performance.now() < end) {
      const n = likes++;
      await store.like({
        postId: POSTS - (n % posts),
        personId: SEED_LIKERS + 1 + n,
      });
    }
  });
  await Promise.all(people);
  await sql.close();
  return Math.round(likes / SECONDS);
}
