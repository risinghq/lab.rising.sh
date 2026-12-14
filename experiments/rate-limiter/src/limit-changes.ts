import type { RedisClient } from "bun";
import type { LimitCache } from "./limits";

const CHANNEL = "limit-changes";

/** Support has saved a new limit for this key. */
export const publishLimitChange = (redis: RedisClient, key: string) => redis.publish(CHANNEL, key);

/**
 * Forgets the cached limit of each key that support changes. A client that
 * connects again is not subscribed any more, and Redis does not keep messages.
 * So each connection subscribes, and then forgets every limit.
 */
export async function followLimitChanges(redis: RedisClient, limits: LimitCache): Promise<void> {
  const subscribe = async () => {
    await redis.subscribe(CHANNEL, (key) => limits.invalidate(key));
    limits.clear();
  };
  await redis.connect();
  await subscribe();
  redis.onconnect = () => void subscribe();
}
