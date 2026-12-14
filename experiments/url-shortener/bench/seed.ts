import { RedisClient } from "bun";
import { encode } from "../src/base62";
import { createSchema } from "../src/store";
import { query, redisUrl } from "./containers";
import { shuffle } from "./fleet";

const BATCH = 10_000;
/** Far above any block the runs will lease. */
const FIRST_NUMBER = 1_000_000_000;

export const longUrl = (code: string) => `https://example.com/articles/${code}?source=newsletter`;

/** Fills Postgres and returns the codes, the most popular first. */
export async function seedLinks(count: number): Promise<string[]> {
  const codes = Array.from({ length: count }, (_, n) => encode(shuffle(BigInt(FIRST_NUMBER + n))));
  await query(async (sql) => {
    await createSchema(sql);
    for (let i = 0; i < count; i += BATCH) {
      const batch = codes.slice(i, i + BATCH);
      await sql`
        INSERT INTO links (code, long_url, creator_id)
        SELECT code, 'https://example.com/articles/' || code || '?source=newsletter', 'seed'
        FROM unnest(${sql.array(batch, "text")}) AS code`;
    }
    await sql`VACUUM ANALYZE links`;
  });
  return codes;
}

/** Puts links into Redis the way the service stores them. */
export async function warmRedis(codes: string[]): Promise<void> {
  const redis = new RedisClient(redisUrl);
  for (let i = 0; i < codes.length; i += BATCH) {
    const puts = codes
      .slice(i, i + BATCH)
      .map((code) =>
        redis.set(code, JSON.stringify({ url: longUrl(code), expiresAt: null }), "PX", 86_400_000),
      );
    await Promise.all(puts);
  }
  redis.close();
}
