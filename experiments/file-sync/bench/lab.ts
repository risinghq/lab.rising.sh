import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { type Part, contentEnds, fixedEnds, parts, sha256 } from "../src/chunk";
import { type Chunker, releaseUrl } from "./settings";

/**
 * curl gives up after a minute below 1 kB/s, and the tree is renamed into place only when curl
 * and tar both ended well, so a cut download never passes for a release.
 */
const DOWNLOAD = `set -o pipefail; curl -s --fail --speed-limit 1024 --speed-time 60 -A lab-bench/1.0 "$0" | tar xJ --strip-components=1 -C "$1"`;

/** One file of a release, by its path inside the tree. */
export interface File {
  path: string;
  bytes: Uint8Array;
}

/** Downloads CPython's releases once and keeps each tree, its packed form and its files' parts. */
export class Lab {
  private readonly trees = new Map<string, File[]>();
  private readonly packs = new Map<string, Uint8Array>();
  private readonly cuts = new Map<string, Part[]>();

  constructor(readonly directory: string) {
    mkdirSync(directory, { recursive: true });
  }

  /** Every file of the release, sorted by path. */
  async files(version: string): Promise<File[]> {
    const cached = this.trees.get(version);
    if (cached) return cached;
    const root = await this.download(version);
    const files: File[] = [];
    for await (const path of new Bun.Glob("**").scan({ cwd: root, dot: true, onlyFiles: true }))
      files.push({ path, bytes: await Bun.file(`${root}/${path}`).bytes() });
    files.sort((a, b) => (a.path < b.path ? -1 : 1));
    this.trees.set(version, files);
    return files;
  }

  /**
   * The release as one large file: each path, a zero byte and the file's bytes, in path order.
   * It stands for a big file that is edited in many places, like a disk image or a database.
   */
  async packed(version: string): Promise<Uint8Array> {
    const cached = this.packs.get(version);
    if (cached) return cached;
    const encoder = new TextEncoder();
    const files = await this.files(version);
    const pack = Buffer.concat(files.flatMap((file) => [encoder.encode(`${file.path}\0`), file.bytes]));
    this.packs.set(version, pack);
    return pack;
  }

  /** The parts of every file in the release, each file cut on its own, as a sync client does. */
  async parts(version: string, chunker: Chunker): Promise<Part[]> {
    const key = `${version} ${chunker.name}`;
    const cached = this.cuts.get(key);
    if (cached) return cached;
    const cut = (await this.files(version)).flatMap((file) => cutWith(file.bytes, chunker));
    this.cuts.set(key, cut);
    return cut;
  }

  private async download(version: string): Promise<string> {
    const root = `${this.directory}/${version}`;
    if (existsSync(root)) return root;
    const part = `${root}.part`;
    rmSync(part, { recursive: true, force: true });
    mkdirSync(part);
    console.log(`downloading ${releaseUrl(version)}`);
    const shell = Bun.spawn(["bash", "-c", DOWNLOAD, releaseUrl(version), part], { stderr: "inherit" });
    if ((await shell.exited) !== 0) throw new Error(`${releaseUrl(version)} did not download`);
    renameSync(part, root);
    return root;
  }
}

export function cutWith(bytes: Uint8Array, chunker: Chunker): Part[] {
  if (chunker.cut === "whole") return parts(bytes, bytes.length ? [bytes.length] : []);
  if (chunker.cut === "fixed") return parts(bytes, fixedEnds(bytes, chunker.size));
  return parts(bytes, contentEnds(bytes, chunker.size));
}

/** Bytes of the parts in `after` that `before` does not have: what an upload of `after` sends. */
export function sent(before: Part[], after: Part[]): number {
  const known = new Set(before.map((part) => part.hash));
  const fresh = new Map<string, number>();
  for (const part of after) if (!known.has(part.hash)) fresh.set(part.hash, part.length);
  let total = 0;
  for (const length of fresh.values()) total += length;
  return total;
}

export const hashOf = (file: File) => sha256(file.bytes);
