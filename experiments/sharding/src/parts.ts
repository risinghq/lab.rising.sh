export const PARTS = 1024;

/** A 32-bit mix, so that neighbouring numbers land far apart. */
export function hash(value: number): number {
  let h = value | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** The part of a company's tasks. A company split by project names the project too. */
export const partOf = (company: number, project?: number) =>
  hash(project === undefined ? company : hash(company) ^ project) % PARTS;

/** The shard when rows are placed with hash(key) % shards. */
export const moduloShard = (company: number, shards: number) =>
  hash(company) % shards;

/** Which shard holds each of the 1,024 parts. Every server keeps a copy. */
export class PartMap {
  constructor(readonly shards: number[]) {}

  static even(count: number): PartMap {
    return new PartMap(Array.from({ length: PARTS }, (_, part) => part % count));
  }

  shardOf(part: number): number {
    return this.shards[part]!;
  }

  get count(): number {
    return Math.max(...this.shards) + 1;
  }

  /** A new shard takes parts from the fullest shards until every shard holds about as many. */
  withNewShard(): PartMap {
    const added = this.count;
    const shards = [...this.shards];
    const target = Math.floor(PARTS / (added + 1));
    const held = (shard: number) => shards.filter((s) => s === shard).length;
    for (let taken = 0; taken < target; taken++) {
      const fullest = Array.from({ length: added }, (_, s) => s).reduce((a, b) =>
        held(b) > held(a) ? b : a,
      );
      shards[shards.lastIndexOf(fullest)] = added;
    }
    return new PartMap(shards);
  }

  /** The parts of other shards leave this one, which then holds only the parts given. */
  withOwnShard(own: number[], shard: number): PartMap {
    const others = Array.from({ length: this.count }, (_, s) => s).filter((s) => s !== shard);
    let next = 0;
    return new PartMap(
      this.shards.map((s, part) => {
        if (own.includes(part)) return shard;
        if (s !== shard) return s;
        return others[next++ % others.length]!;
      }),
    );
  }
}
