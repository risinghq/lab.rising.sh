import type { Decision } from "./bucket";
import type { BucketStore, NamedLimit } from "./store";

/**
 * Splits the callers over several stores. All the limits of a caller are on one
 * of them, so one script can still take from every limit or from none.
 */
export class ShardedStore implements BucketStore {
  constructor(private shards: BucketStore[]) {}

  take(caller: string, limits: NamedLimit[]): Promise<Decision[]> {
    return this.shards[Bun.hash.crc32(caller) % this.shards.length]!.take(caller, limits);
  }
}
