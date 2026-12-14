import { RedisClient } from "bun";
import { take, type BucketState } from "../../src/bucket";
import { RedisStore } from "../../src/redis-store";
import { FLEET, FREE, type Lab } from "../lab";

const ROUNDS = 100;

type Take = (redis: RedisClient, key: string) => Promise<boolean>;

const inOneScript: Take = async (redis, key) => (await new RedisStore(redis).take(key, FREE)).allowed;

const inTwoCalls: Take = async (redis, key) => {
  const saved = await redis.get(key);
  const state: BucketState | undefined = saved ? JSON.parse(saved) : undefined;
  const result = take(state, FREE, Date.now() / 1000);
  await redis.set(key, JSON.stringify(result.state));
  return result.decision.allowed;
};

/** Every gateway asks for the same key at the same moment. */
export async function race({ redis }: Lab) {
  const fleet = await Promise.all(Array.from({ length: FLEET }, () => connect(redis.url)));
  const compare = async (name: string, each: Take) => ({
    /** One token is left, and each gateway has one request. */
    lastToken: await rounds(fleet, `last:${name}`, each, 99, 1),
    /** The bucket is full, and each gateway has ten requests at once. */
    fullBucket: await rounds(fleet, `full:${name}`, each, 0, 10),
  });
  const result = { twoCalls: await compare("calls", inTwoCalls), script: await compare("script", inOneScript) };
  for (const client of fleet) client.close();
  return result;
}

async function connect(url: string): Promise<RedisClient> {
  const client = new RedisClient(url);
  await client.connect();
  return client;
}

/** The requests that passed, a round: the median and the most. */
async function rounds(fleet: RedisClient[], name: string, each: Take, used: number, requests: number) {
  const passed: number[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    const key = `${name}:${round}`;
    for (let n = 0; n < used; n++) await each(fleet[0]!, key);
    const answers = await Promise.all(fleet.flatMap((redis) => Array.from({ length: requests }, () => each(redis, key))));
    passed.push(answers.filter(Boolean).length);
  }
  passed.sort((a, b) => a - b);
  return { median: passed[ROUNDS / 2]!, most: passed.at(-1)! };
}
