import type { RedisClient } from "bun";

/** Posts that a list keeps. It may hold a few more until the next cut. */
export const LENGTH = 200;
/** A list is cut only when it is this much too long, so most posts cost one step. */
const SLACK = 20;
/** Last in a list that holds every post there is for the person. */
const END = "0";
/** A server that stops while it builds a list holds the place for this long. */
const BUILD_MS = 10_000;

/** Adds only to a list that exists. A new list with one post would hide all the older ones. */
const PUSH = `
  for _, list in ipairs(KEYS) do
    if redis.call('LPUSHX', list, ARGV[1]) > ${LENGTH + SLACK} then
      redis.call('LTRIM', list, 0, ${LENGTH - 1})
    end
  end`;

const BEGIN = `
  if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
  redis.call('RPUSH', KEYS[1], ARGV[1])
  redis.call('PEXPIRE', KEYS[1], ${BUILD_MS})
  return 1`;

/** Puts the older posts behind the ones that arrived during the build. */
const FINISH = `
  if redis.call('LINDEX', KEYS[1], -1) ~= ARGV[1] then return 0 end
  redis.call('RPOP', KEYS[1])
  redis.call('RPUSH', KEYS[1], unpack(ARGV, 3))
  redis.call('PERSIST', KEYS[1])
  redis.call('SET', KEYS[2], ARGV[2])
  return 1`;

export interface FeedList {
  /** Newest first, each once. */
  ids: number[];
  /** Nothing older exists. */
  complete: boolean;
  following: number[];
}

/** The prepared feeds in Redis: for each person, post ids and the accounts they follow. */
export class Lists {
  private constructor(
    private readonly redis: RedisClient,
    private readonly scripts: { push: string; begin: string; finish: string },
  ) {}

  static async open(redis: RedisClient): Promise<Lists> {
    const [push, begin, finish] = await Promise.all(
      [PUSH, BEGIN, FINISH].map((script) => redis.send("SCRIPT", ["LOAD", script])),
    );
    return new Lists(redis, { push, begin, finish });
  }

  async push(post: number, people: number[]): Promise<void> {
    if (!people.length) return;
    await this.run(this.scripts.push, people.map(listOf), [String(post)]);
  }

  /** The person's list, or null when it has to be built. */
  async read(person: number): Promise<FeedList | null> {
    const [entries, following] = await Promise.all([
      this.redis.send("LRANGE", [listOf(person), "0", "-1"]) as Promise<string[]>,
      this.redis.get(followingOf(person)),
    ]);
    const last = entries.at(-1);
    if (last === undefined || last.startsWith("build") || following === null) return null;
    return {
      ids: newestFirst(entries.map(Number)),
      complete: last === END,
      following: following.split(",").map(Number),
    };
  }

  /** Holds the place for a build, so posts that arrive from now on are kept. Null when somebody else builds. */
  async begin(person: number): Promise<string | null> {
    const build = `build ${crypto.randomUUID()}`;
    const began = await this.run(this.scripts.begin, [listOf(person)], [build]);
    return began ? build : null;
  }

  async finish(person: number, build: string, ids: number[], following: number[]): Promise<void> {
    const entries = ids.length < LENGTH ? [...ids.map(String), END] : ids.map(String);
    await this.run(
      this.scripts.finish,
      [listOf(person), followingOf(person)],
      [build, following.join(","), ...entries],
    );
  }

  async forget(person: number): Promise<void> {
    await this.redis.send("DEL", [listOf(person), followingOf(person)]);
  }

  private run(script: string, keys: string[], values: string[]): Promise<unknown> {
    return this.redis.send("EVALSHA", [script, String(keys.length), ...keys, ...values]);
  }
}

export const listOf = (person: number) => `feed:${person}`;
export const followingOf = (person: number) => `following:${person}`;

/** Two workers can add posts in either order, and a repeated job adds a post twice. */
const newestFirst = (ids: number[]) =>
  [...new Set(ids)].filter((id) => id > 0).sort((a, b) => b - a);
