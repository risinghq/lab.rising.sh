import type { RedisClient } from "bun";

/** The sorted set of every player's packed score. */
export const BOARD = "board";

export async function record(redis: RedisClient, player: number, score: number): Promise<void> {
  await redis.send("ZADD", [BOARD, String(score), String(player)]);
}

/** 1 for the best player, or null for one with no score. */
export async function rankOf(redis: RedisClient, player: number): Promise<number | null> {
  const rank = (await redis.send("ZREVRANK", [BOARD, String(player)])) as number | null;
  return rank === null ? null : rank + 1;
}

/** The ids of the best players, best first. */
export async function top(redis: RedisClient, count: number): Promise<string[]> {
  return (await redis.send("ZREVRANGE", [BOARD, "0", String(count - 1)])) as string[];
}

/** Adds many players in one command. */
export async function recordMany(redis: RedisClient, key: string, players: { id: number; score: number }[]): Promise<void> {
  if (!players.length) return;
  await redis.send("ZADD", [key, ...players.flatMap(({ id, score }) => [String(score), String(id)])]);
}
