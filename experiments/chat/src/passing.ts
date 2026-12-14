import { RedisClient } from "bun";

/** Carries a message to the servers that have an app of one of its members. */
export interface Passing {
  /** Connects to Redis, or starts again after the connection broke. */
  listen(): Promise<void>;
  /** The first app of this person connects here. From now on their messages arrive. */
  arrive(person: number): Promise<void>;
  /** The last app of this person left. */
  leave(person: number): Promise<void>;
  pass(conversation: number, members: number[], text: string): Promise<unknown>;
}

/** Writes to the apps that these people have on this server. */
export type Deliver = (people: number[], text: string) => void;

export const WAYS = ["a channel for each conversation", "a list of who is where"] as const;
export type Way = (typeof WAYS)[number];

/**
 * The two connections a server has to Redis. A connection that listens cannot
 * ask anything else.
 */
export class RedisLinks {
  readonly asks: RedisClient;
  readonly listens: RedisClient;

  constructor(url: string) {
    this.asks = new RedisClient(url, { maxRetries: 1_000_000 });
    this.listens = new RedisClient(url, { maxRetries: 1_000_000 });
  }

  async open(): Promise<void> {
    await Promise.all([this.asks.connect(), this.listens.connect()]);
  }

  close(): void {
    this.asks.close();
    this.listens.close();
  }
}

/** Every server subscribes to the conversations of its apps. */
export class ConversationChannels implements Passing {
  /** The people of each conversation who have an app here. */
  private readonly here = new Map<number, number[]>();
  private readonly conversationsOf = new Map<number, number[]>();
  /** Redis answers in order, so the newest subscription waits for all before it. */
  private newest: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly links: RedisLinks,
    private readonly deliver: Deliver,
    private readonly conversations: (person: number) => Promise<number[]>,
  ) {}

  async listen(): Promise<void> {
    const all = [...this.here.keys()];
    for (let i = 0; i < all.length; i += 1000) await this.subscribe(all.slice(i, i + 1000));
  }

  async arrive(person: number): Promise<void> {
    const conversations = await this.conversations(person);
    this.conversationsOf.set(person, conversations);
    const unheard = conversations.filter((id) => !this.here.has(id));
    for (const id of conversations) this.here.set(id, [...(this.here.get(id) ?? []), person]);
    if (unheard.length) this.newest = this.subscribe(unheard);
    await this.newest;
  }

  async leave(person: number): Promise<void> {
    const alone: string[] = [];
    for (const id of this.conversationsOf.get(person) ?? []) {
      const others = this.here.get(id)!.filter((other) => other !== person);
      if (others.length) this.here.set(id, others);
      else {
        this.here.delete(id);
        alone.push(String(id));
      }
    }
    this.conversationsOf.delete(person);
    if (alone.length) await this.links.listens.unsubscribe(alone);
  }

  pass(conversation: number, _members: number[], text: string) {
    return this.links.asks.publish(String(conversation), text);
  }

  private subscribe(conversations: number[]): Promise<unknown> {
    return this.links.listens.subscribe(conversations.map(String), (text, channel) =>
      this.deliver(this.here.get(Number(channel)) ?? [], text),
    );
  }
}

/**
 * ARGV: the text, then people. Each person has a set of the servers with one of
 * their apps. Every server gets the text once, after the people it is for. A
 * server that does not listen any more is taken out of the sets.
 */
const PASS = `
local at = {}
for i = 2, #ARGV do
  for _, server in ipairs(redis.call('SMEMBERS', 'on:' .. ARGV[i])) do
    at[server] = at[server] or {}
    table.insert(at[server], ARGV[i])
  end
end
for server, people in pairs(at) do
  if redis.call('PUBLISH', 'server:' .. server, table.concat(people, ',') .. ' ' .. ARGV[1]) == 0 then
    for _, person in ipairs(people) do redis.call('SREM', 'on:' .. person, server) end
  end
end`;

/** Redis knows the servers of each person, and every server has one channel. */
export class WhoIsWhere implements Passing {
  private readonly server = crypto.randomUUID().slice(0, 8);
  private readonly here = new Set<number>();
  private script = "";

  constructor(
    private readonly links: RedisLinks,
    private readonly deliver: Deliver,
  ) {}

  /** The channel comes first: a server in a set that does not listen is taken out. */
  async listen(): Promise<void> {
    this.script = await this.links.asks.send("SCRIPT", ["LOAD", PASS]);
    await this.links.listens.subscribe(`server:${this.server}`, (received) => {
      const end = received.indexOf(" ");
      this.deliver(received.slice(0, end).split(",").map(Number), received.slice(end + 1));
    });
    const all = [...this.here];
    for (let i = 0; i < all.length; i += 1000) await Promise.all(all.slice(i, i + 1000).map(this.add));
  }

  async arrive(person: number): Promise<void> {
    this.here.add(person);
    await this.add(person);
  }

  async leave(person: number): Promise<void> {
    this.here.delete(person);
    await this.links.asks.srem(`on:${person}`, this.server);
  }

  async pass(_conversation: number, members: number[], text: string) {
    if (members.length === 0) return;
    return this.links.asks.send("EVALSHA", [this.script, "0", text, ...members.map(String)]);
  }

  private readonly add = async (person: number) => {
    await this.links.asks.sadd(`on:${person}`, this.server);
  };
}
