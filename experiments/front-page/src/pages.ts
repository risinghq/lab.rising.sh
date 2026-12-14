import type { Page, PageEncoder } from "./encoding";
import { Kept } from "./kept";
import type { PostStore } from "./store";

export interface Pages {
  frontPage(): Promise<Page> | Page;
  post(id: number): Promise<Page> | Page;
}

/** Reads and compresses every page again for each request. */
export class FreshPages implements Pages {
  constructor(
    private readonly store: PostStore,
    private readonly encoder: PageEncoder,
  ) {}

  async frontPage(): Promise<Page> {
    return this.encoder.page(await this.store.newest());
  }

  async post(id: number): Promise<Page> {
    return this.encoder.page(await this.store.find(id));
  }
}

export interface KeepOptions {
  forMs: number;
  /** How many post pages to keep. The one opened longest ago goes first. */
  posts: number;
  now: () => number;
}

/** Answers from a page read a moment ago, so likes can be that much out of date. */
export class KeptPages implements Pages {
  private readonly front: Kept<Page>;
  private readonly posts = new Map<number, Kept<Page>>();

  constructor(
    private readonly fresh: Pages,
    private readonly keep: KeepOptions,
  ) {
    this.front = this.kept(async () => fresh.frontPage());
  }

  frontPage(): Promise<Page> | Page {
    return this.front.get();
  }

  post(id: number): Promise<Page> | Page {
    const page =
      this.posts.get(id) ?? this.kept(async () => this.fresh.post(id));
    this.posts.delete(id);
    this.posts.set(id, page);
    if (this.posts.size > this.keep.posts)
      this.posts.delete(this.posts.keys().next().value!);
    return page.get();
  }

  private kept(read: () => Promise<Page>): Kept<Page> {
    return new Kept(read, this.keep.forMs, this.keep.now);
  }
}
