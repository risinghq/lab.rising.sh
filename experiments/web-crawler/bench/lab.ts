import { shares, type Shares } from "@lab/bench-kit/machine";
import { mkdirSync } from "node:fs";
import { captures, type Capture } from "./commoncrawl";
import { FROM, TO } from "./settings";

export class Lab {
  private shared?: Shares;

  private constructor(readonly directory: string) {}

  /** The cores for the crawler, Postgres and the load. Only the runs that pin processes ask. */
  get cpus(): Shares {
    return (this.shared ??= shares());
  }

  static async open(directory: string): Promise<Lab> {
    mkdirSync(`${directory}/index`, { recursive: true });
    mkdirSync(`${directory}/warc`, { recursive: true });
    return new Lab(directory);
  }

  /** Every capture of the slice in one crawl, and how many lines the whole index of it has. */
  index(crawl: string) {
    return captures(crawl, FROM, TO, `${this.directory}/index`);
  }

  /** The pages a crawl fetched: answered 200 and stored as a page, not a redirect or robots.txt. */
  async *pages(crawl: string): AsyncGenerator<Capture> {
    for await (const capture of (await this.index(crawl)).captures) {
      if (capture.status === 200 && capture.filename.includes("/warc/"))
        yield capture;
    }
  }

  async close(): Promise<void> {}
}

export const round = (n: number, digits = 0) => Number(n.toFixed(digits));
export function percentile(sorted: ArrayLike<number>, p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!;
}
/** Bytes held by the JavaScript heap, after a full collection. */
export function heapBytes(): number {
  Bun.gc(true);
  return process.memoryUsage().heapUsed;
}
