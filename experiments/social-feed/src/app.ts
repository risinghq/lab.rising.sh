import { RedisClient, SQL } from "bun";
import { Famous } from "./famous";
import { Feed } from "./feed";
import { Gate } from "./gate";
import { Ids } from "./ids";
import { Lists } from "./lists";
import { type Post, Posts } from "./posts";
import { Texts } from "./texts";

export interface AppOptions {
  database: string;
  redis: string;
  /** Connections to Postgres. */
  connections: number;
  /** Lists that this server builds at once, and how many may wait for their turn. */
  builds: { atOnce: number; mayWait: number };
}

/** Everything one server of the feed does. */
export class App {
  private constructor(
    readonly sql: SQL,
    private readonly redis: RedisClient,
    readonly posts: Posts,
    readonly lists: Lists,
    readonly texts: Texts,
    readonly famous: Famous,
    readonly feed: Feed,
    private readonly ids: Ids,
  ) {}

  static async open({ database, redis: url, connections, builds }: AppOptions): Promise<App> {
    const sql = new SQL(database, { max: connections });
    const redis = new RedisClient(url);
    const posts = new Posts(sql);
    const lists = await Lists.open(redis);
    const texts = new Texts(redis, posts);
    const famous = await Famous.open(posts);
    const gate = new Gate(builds.atOnce, builds.mayWait);
    const feed = new Feed({ posts, lists, texts, famous, builds: gate });
    return new App(sql, redis, posts, lists, texts, famous, feed, new Ids(process.pid % 64));
  }

  /** The author sees the post at once. The followers get it from the workers. */
  async write(author: number, text: string): Promise<Post> {
    const post = { id: this.ids.next(), author, text };
    await this.posts.add(post);
    await this.lists.push(post.id, [author]);
    return post;
  }

  async remove(id: number): Promise<void> {
    await this.posts.remove(id);
    await this.texts.remove(id);
  }

  /** The next time the person opens the feed, it is built for the accounts they follow now. */
  async follow(follower: number, author: number): Promise<void> {
    await this.posts.follow(follower, author);
    await this.lists.forget(follower);
  }

  async unfollow(follower: number, author: number): Promise<void> {
    await this.posts.unfollow(follower, author);
    await this.lists.forget(follower);
  }

  async close(): Promise<void> {
    this.redis.close();
    await this.sql.close();
  }
}
