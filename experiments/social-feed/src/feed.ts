import type { Famous } from "./famous";
import type { Gate } from "./gate";
import { type FeedList, LENGTH, type Lists } from "./lists";
import type { Post, Posts } from "./posts";
import type { Texts } from "./texts";

const PAGE = 20;
const NOW = Number.MAX_SAFE_INTEGER;

export interface FeedParts {
  posts: Posts;
  lists: Lists;
  texts: Texts;
  famous: Famous;
  builds: Gate;
}

/** One page of somebody's feed: the prepared list, and the posts of the famous. */
export class Feed {
  constructor(private readonly parts: FeedParts) {}

  /** The newest posts older than `before`. */
  async page(person: number, before = NOW): Promise<Post[]> {
    const list = (await this.parts.lists.read(person)) ?? (await this.build(person));
    const famous = this.parts.famous.among(list.following);
    const { ids, reachesTo } = await this.candidates(list, famous, before);
    const page = await this.fill(ids.filter((id) => id < before && id >= reachesTo), list.following);
    if (page.length === PAGE || reachesTo === 0) return page;
    return this.gather(list.following, before);
  }

  /** Without a list: asks Postgres for the newest posts of every account. */
  async gather(following: number[], before = NOW): Promise<Post[]> {
    const { posts, texts } = this.parts;
    const ids = await posts.newest(following, before, PAGE);
    return texts.byId(ids);
  }

  /** Ids from the list and from the famous. Below `reachesTo` one of them may have left something out. */
  private async candidates({ ids, complete }: FeedList, famous: number[], before: number) {
    const ends = complete ? [] : [ids.at(-1) ?? NOW];
    if (!famous.length) return { ids, reachesTo: Math.max(0, ...ends) };
    const { posts } = this.parts;
    const theirs =
      before === NOW
        ? await this.parts.famous.newestOf(famous)
        : [await posts.newest(famous, before, PAGE)];
    for (const some of theirs) if (some.length >= PAGE) ends.push(some.at(-1)!);
    const all = new Set([...ids, ...theirs.flat()]);
    return { ids: [...all].sort((a, b) => b - a), reachesTo: Math.max(0, ...ends) };
  }

  /** The first posts that still exist, from accounts that the person still follows. */
  private async fill(ids: number[], following: number[]): Promise<Post[]> {
    const followed = new Set(following);
    const page: Post[] = [];
    for (let at = 0; at < ids.length && page.length < PAGE; at += PAGE) {
      const posts = await this.parts.texts.byId(ids.slice(at, at + PAGE));
      page.push(...posts.filter(({ author }) => followed.has(author)));
    }
    return page.slice(0, PAGE);
  }

  private build(person: number): Promise<FeedList> {
    return this.parts.builds.run(async () => {
      const { lists, posts, famous } = this.parts;
      const build = await lists.begin(person);
      const following = await posts.following(person);
      const skip = new Set(famous.among(following));
      const ids = await posts.newest(following.filter((author) => !skip.has(author)), NOW, LENGTH);
      if (build) await lists.finish(person, build, ids, following);
      return { ids, following, complete: ids.length < LENGTH };
    });
  }
}
