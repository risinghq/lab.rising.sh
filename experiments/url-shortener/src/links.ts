import type { CodeSource } from "./codes";
import type { Link, NewLink } from "./link";
import type { LocalCache } from "./local-cache";
import type { ReadCap } from "./read-cap";
import type { SharedCache } from "./shared-cache";
import { SingleFlight } from "./single-flight";
import type { LinkStore } from "./store";

const MISSING_TTL_MS = 5000;

export interface LinksOptions {
  store: LinkStore;
  shared: SharedCache;
  local: LocalCache;
  codes: CodeSource;
  reads: ReadCap;
  now: () => number;
  /** How long Redis may keep a link. Zero or less means not at all. */
  sharedTtl: (link: Link, now: number) => number;
}

/** Finds and creates links through the three tiers: memory, Redis, Postgres. */
export class Links {
  private readonly flights = new SingleFlight<Link | null>();

  constructor(private readonly options: LinksOptions) {}

  async find(code: string): Promise<Link | null> {
    const { local, now } = this.options;
    const known = local.get(code, now());
    if (known) return known;
    const joined = this.flights.has(code);
    const link = await this.fly(code);
    // A lookup we joined may have read before the link was created, and its
    // creator may already have the code. Only a later lookup can say "not found".
    return link === null && joined ? this.fly(code) : link;
  }

  /** Returns the stored link, or null when the alias is taken. */
  async create(link: Omit<NewLink, "code">, alias?: string): Promise<NewLink | null> {
    const created = alias ? await this.insert({ ...link, code: alias }) : await this.insertGenerated(link);
    if (created) await this.share(created.code, created);
    return created;
  }

  private async insertGenerated(link: Omit<NewLink, "code">): Promise<NewLink> {
    // A generated code can only be taken by an alias, so the loop is short.
    for (;;) {
      const created = await this.insert({ ...link, code: await this.options.codes.take() });
      if (created) return created;
    }
  }

  private async insert(link: NewLink): Promise<NewLink | null> {
    return (await this.options.store.insert(link)) ? link : null;
  }

  private fly(code: string): Promise<Link | null> {
    return this.flights.run(code, () => this.fetch(code));
  }

  private async fetch(code: string): Promise<Link | null> {
    const { store, shared, local, reads, now } = this.options;
    const cached = await shared.get(code);
    const link = cached === undefined ? await reads.run(() => store.find(code)) : cached;
    if (link) local.put(code, link, now());
    if (cached === undefined) {
      await (link ? this.share(code, link) : shared.putMissing(code, MISSING_TTL_MS));
    }
    return link;
  }

  private async share(code: string, { url, expiresAt }: Link): Promise<void> {
    const ttl = this.options.sharedTtl({ url, expiresAt }, this.options.now());
    if (ttl > 0) await this.options.shared.putLink(code, { url, expiresAt }, Math.ceil(ttl));
  }
}
