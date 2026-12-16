/** One version of a file: its parts in order, or a mark that it was deleted. */
export interface Version {
  number: number;
  parts: string[];
  deleted: boolean;
  /** When this version was saved. */
  at: number;
  /** When a newer version replaced it. Undefined while it is the newest. */
  replacedAt?: number;
}

/** A line of the change log. A device asks for every line after the last one it saw. */
export interface Change {
  cursor: number;
  path: string;
  version: number;
}

export type Saved = { path: string; version: number; conflict: boolean };

/**
 * The server side of a synced folder. Parts are stored once, under their hash, and never change.
 * A file is a list of part hashes, so an old version costs only its list and the parts no newer
 * version shares.
 */
export class Folder {
  private readonly parts = new Map<string, Uint8Array>();
  private readonly files = new Map<string, Version[]>();
  private readonly log: Change[] = [];

  /** The hashes the server does not have yet. The device uploads only these. */
  missing(hashes: string[]): string[] {
    return [...new Set(hashes)].filter((hash) => !this.parts.has(hash));
  }

  putPart(hash: string, bytes: Uint8Array): void {
    this.parts.set(hash, bytes);
  }

  /**
   * Saves a new list for `path`. `base` is the version the device started from, 0 for a new
   * file. When somebody saved a newer version meanwhile, the list is kept beside it as a
   * conflicted copy, and neither side loses work.
   */
  save(path: string, base: number, hashes: string[], device: string, at: number): Saved {
    const lacking = this.missing(hashes);
    if (lacking.length) throw new Error(`${lacking.length} parts are not uploaded`);
    const head = this.head(path);
    if ((head?.number ?? 0) !== base && !(head?.deleted && base === 0)) {
      const copy = conflictedName(path, device);
      return { ...this.append(copy, hashes, false, at), conflict: true };
    }
    return { ...this.append(path, hashes, false, at), conflict: false };
  }

  /** Marks the file deleted. Its parts stay until `collect` finds no version that needs them. */
  remove(path: string, at: number): Saved {
    if (!this.head(path) || this.head(path)!.deleted) throw new Error(`${path} does not exist`);
    return { ...this.append(path, [], true, at), conflict: false };
  }

  /** Makes the version that was newest at `at` the newest again. */
  restore(path: string, at: number, now: number): Saved {
    const old = this.files.get(path)?.findLast((version) => version.at <= at);
    if (!old || old.deleted) throw new Error(`${path} did not exist then`);
    return { ...this.append(path, old.parts, false, now), conflict: false };
  }

  changesAfter(cursor: number): Change[] {
    return this.log.filter((change) => change.cursor > cursor);
  }

  head(path: string): Version | undefined {
    return this.files.get(path)?.at(-1);
  }

  read(path: string): Uint8Array {
    const head = this.head(path);
    if (!head || head.deleted) throw new Error(`${path} does not exist`);
    return Buffer.concat(head.parts.map((hash) => this.parts.get(hash)!));
  }

  /**
   * Deletes the parts that no version from the last `keep` milliseconds uses. A version counts
   * while it is the newest, and for `keep` after a newer one replaced it.
   */
  collect(now: number, keep: number): number {
    const used = new Set<string>();
    for (const versions of this.files.values())
      for (const version of versions)
        if (version.replacedAt === undefined || now - version.replacedAt < keep)
          for (const hash of version.parts) used.add(hash);
    let freed = 0;
    for (const [hash, bytes] of this.parts)
      if (!used.has(hash)) {
        this.parts.delete(hash);
        freed += bytes.length;
      }
    return freed;
  }

  storedBytes(): number {
    let total = 0;
    for (const bytes of this.parts.values()) total += bytes.length;
    return total;
  }

  private append(path: string, parts: string[], deleted: boolean, at: number) {
    const versions = this.files.get(path) ?? [];
    this.files.set(path, versions);
    const last = versions.at(-1);
    if (last) last.replacedAt = at;
    const number = (last?.number ?? 0) + 1;
    versions.push({ number, parts, deleted, at });
    this.log.push({ cursor: this.log.length + 1, path, version: number });
    return { path, version: number };
  }
}

/** `report.xlsx` saved by Ben's laptop beside a newer one becomes `report (Ben's laptop).xlsx`. */
export function conflictedName(path: string, device: string): string {
  const slash = path.lastIndexOf("/") + 1;
  const dot = path.lastIndexOf(".");
  const end = dot > slash ? dot : path.length;
  return `${path.slice(0, end)} (${device})${path.slice(end)}`;
}
