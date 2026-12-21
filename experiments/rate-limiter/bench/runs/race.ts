import { RedisClient } from "bun";
import { take, type BucketState } from "../../src/bucket";
import { RedisStore } from "../../src/redis-store";
import { bucketKey } from "../../src/store";
import { FLEET, PLAN, type Lab } from "../lab";

const ROUNDS = 100;
const ALL = { name: "all", ...PLAN.all };
const HISTORY = { name: "history", ...PLAN.history };

type Take = (redis: RedisClient, key: string) => Promise<boolean>;

const inOneScript: Take = async (redis, key) => (await new RedisStore(redis).take(key, [ALL]))[0]!.allowed;

const inTwoCalls: Take = async (redis, key) => {
  const saved = await redis.get(key);
  const state: BucketState | undefined = saved ? JSON.parse(saved) : undefined;
  const [result] = take([{ state, limit: ALL }], Date.now() / 1000);
  await redis.set(key, JSON.stringify(result!.state));
  return result!.decision.allowed;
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
  const result = {
    twoCalls: await compare("calls", inTwoCalls),
    script: await compare("script", inOneScript),
    downloads: await downloads(fleet),
  };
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
    passed.push(await askTogether(fleet, requests, (redis) => each(redis, key)));
  }
  passed.sort((a, b) => a - b);
  return { median: passed[ROUNDS / 2]!, most: passed.at(-1)! };
}

/** Each gateway asks for ten downloads at once. Two limits cover them, and both must lose the same. */
async function downloads(fleet: RedisClient[]) {
  const results: { passed: number; taken: number }[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    const key = `downloads:${round}`;
    const passed = await askTogether(fleet, 10, async (redis) =>
      (await new RedisStore(redis).take(key, [ALL, HISTORY])).every(({ allowed }) => allowed),
    );
    const left = parseFloat((await fleet[0]!.get(bucketKey(key, ALL)))!);
    results.push({ passed, taken: Math.round(ALL.capacity - left) });
  }
  const passed = results.map((result) => result.passed);
  return {
    least: Math.min(...passed),
    most: Math.max(...passed),
    /** Rounds in which the limit for all requests did not lose one token for each download that passed. */
    different: results.filter((result) => result.passed !== result.taken).length,
  };
}

async function askTogether(fleet: RedisClient[], requests: number, ask: (redis: RedisClient) => Promise<boolean>) {
  const answers = await Promise.all(fleet.flatMap((redis) => Array.from({ length: requests }, () => ask(redis))));
  return answers.filter(Boolean).length;
}
