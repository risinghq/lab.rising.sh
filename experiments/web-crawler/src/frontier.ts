/** How the crawler treats each site. */
export interface Limits {
  /** The wait after a page of a site ends, before the next page of that site starts. */
  pauseMs: number;
  /** The most pages taken from one site. A site with endless pages stops here. */
  pagesPerSite: number;
  /** The most links followed from a starting page. */
  depth: number;
}

export interface Page {
  url: string;
  site: string;
  depth: number;
}

interface Site {
  name: string;
  urls: string[];
  depths: number[];
  head: number;
  accepted: number;
  readyAt: number;
  busy: boolean;
  queued: boolean;
}

/**
 * The pages still to fetch, one queue for each site. A site has at most one page in progress,
 * and its next page waits `pauseMs` after the last one ended. A heap orders the waiting sites
 * by the time each may be asked again, so `take` costs the same with ten sites or a million.
 */
export class Frontier {
  private sites = new Map<string, Site>();
  private heap: Site[] = [];
  private waiting = 0;
  rejected = { deep: 0, full: 0 };

  constructor(readonly limits: Limits) {}

  /** Queues a page. False when the site already has its share or the page is too deep. */
  add(url: string, site: string, depth: number): boolean {
    if (depth > this.limits.depth) {
      this.rejected.deep++;
      return false;
    }
    let entry = this.sites.get(site);
    if (!entry) {
      entry = {
        name: site,
        urls: [],
        depths: [],
        head: 0,
        accepted: 0,
        readyAt: 0,
        busy: false,
        queued: false,
      };
      this.sites.set(site, entry);
    }
    if (entry.accepted >= this.limits.pagesPerSite) {
      this.rejected.full++;
      return false;
    }
    entry.accepted++;
    entry.urls.push(url);
    entry.depths.push(depth);
    this.waiting++;
    if (!entry.busy && !entry.queued) this.push(entry);
    return true;
  }

  /** The next page whose site may be asked at `now`, or the milliseconds until one may be. */
  take(now: number): Page | number {
    const top = this.heap[0];
    if (!top) return Infinity;
    if (top.readyAt > now) return top.readyAt - now;
    this.pop();
    const page = {
      url: top.urls[top.head]!,
      site: top.name,
      depth: top.depths[top.head]!,
    };
    top.head++;
    if (top.head === top.urls.length) {
      top.urls = [];
      top.depths = [];
      top.head = 0;
    }
    top.busy = true;
    this.waiting--;
    return page;
  }

  /** Marks the page of `site` finished at `now`, which starts that site's pause. */
  done(site: string, now: number): void {
    const entry = this.sites.get(site)!;
    entry.busy = false;
    entry.readyAt = now + this.limits.pauseMs;
    if (entry.head < entry.urls.length) this.push(entry);
  }

  /** Pages queued and not yet taken. */
  get size(): number {
    return this.waiting;
  }

  get siteCount(): number {
    return this.sites.size;
  }

  private push(site: Site): void {
    site.queued = true;
    const heap = this.heap;
    let i = heap.push(site) - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heap[parent]!.readyAt <= site.readyAt) break;
      heap[i] = heap[parent]!;
      i = parent;
    }
    heap[i] = site;
  }

  private pop(): void {
    const heap = this.heap;
    heap[0]!.queued = false;
    const last = heap.pop()!;
    if (heap.length === 0) return;
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= heap.length) break;
      if (
        child + 1 < heap.length &&
        heap[child + 1]!.readyAt < heap[child]!.readyAt
      )
        child++;
      if (heap[child]!.readyAt >= last.readyAt) break;
      heap[i] = heap[child]!;
      i = child;
    }
    heap[i] = last;
  }
}
