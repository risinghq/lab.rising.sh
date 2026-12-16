import { existsSync, renameSync } from "node:fs";
import { createGunzip } from "node:zlib";
import { Readable } from "node:stream";

const SOURCE = "https://data.commoncrawl.org";
const TRIES = 6;
/**
 * Common Crawl asks for one request at a time from an address, a pause between them, and a
 * named client. A refused request waits minutes before it tries again.
 */
const PAUSE_MS = 2000;
let last = Promise.resolve();

/** Runs requests one after another, with the pause between them. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const result = last.then(work);
  last = result.then(
    () => Bun.sleep(PAUSE_MS),
    () => Bun.sleep(PAUSE_MS),
  );
  return result;
}

/** Saves `path`, or the bytes `from` to `to` of it, in `file`. A saved file is not fetched again. */
export async function download(
  path: string,
  file: string,
  range?: [number, number],
): Promise<string> {
  if (existsSync(file)) return file;
  const headers: Record<string, string> = { "user-agent": "lab-bench/1.0" };
  if (range) headers.range = `bytes=${range[0]}-${range[1] - 1}`;
  for (let attempt = 1; ; attempt++) {
    const status = await inTurn(async () => {
      const response = await fetch(`${SOURCE}/${path}`, { headers });
      if (!response.ok) return response.status;
      // A download cut short must not look like a finished file.
      await Bun.write(`${file}.part`, response);
      renameSync(`${file}.part`, file);
      return 0;
    });
    if (status === 0) return file;
    console.log(`${path}: ${status}, attempt ${attempt}`);
    if (attempt === TRIES) throw new Error(`${path}: ${status}`);
    await Bun.sleep(60_000 * attempt);
  }
}

/** The text lines of a gzip file, which may hold many gzip members one after another. */
export async function* gzipLines(file: string): AsyncGenerator<string> {
  let rest = "";
  const decoder = new TextDecoder();
  for await (const chunk of Readable.fromWeb(
    Bun.file(file).stream() as never,
  ).pipe(createGunzip())) {
    const text = rest + decoder.decode(chunk as Uint8Array, { stream: true });
    const lines = text.split("\n");
    rest = lines.pop()!;
    yield* lines;
  }
  if (rest) yield rest;
}

/** One line of the address index of a crawl. */
export interface Capture {
  key: string;
  time: number;
  url: string;
  status: number;
  mime: string;
  digest: string;
  length: number;
  offset: number;
  filename: string;
}

export function capture(line: string): Capture {
  const space = line.indexOf(" ");
  const json = line.indexOf(" ", space + 1);
  const fields = JSON.parse(line.slice(json + 1));
  const stamp = line.slice(space + 1, json);
  return {
    key: line.slice(0, space),
    time: Date.UTC(
      +stamp.slice(0, 4),
      +stamp.slice(4, 6) - 1,
      +stamp.slice(6, 8),
      +stamp.slice(8, 10),
      +stamp.slice(10, 12),
      +stamp.slice(12, 14),
    ),
    url: fields.url,
    status: Number(fields.status),
    mime: fields.mime ?? "",
    digest: fields.digest ?? "",
    length: Number(fields.length ?? 0),
    offset: Number(fields.offset ?? 0),
    filename: fields.filename ?? "",
  };
}

/** One block of the index: the first key in it, and where it is stored. */
interface Block {
  key: string;
  file: string;
  offset: number;
  length: number;
}

/**
 * The captures of one crawl whose keys lie from `from` to `to`, read from the index. The index
 * of a crawl is sorted by key, and `cluster.idx` says where each block of 3,000 lines starts,
 * so only the blocks of the range are fetched.
 */
export async function captures(
  crawl: string,
  from: string,
  to: string,
  directory: string,
) {
  const base = `cc-index/collections/${crawl}/indexes`;
  const clusters = await download(
    `${base}/cluster.idx`,
    `${directory}/${crawl}.cluster.idx`,
  );
  const blocks: Block[] = [];
  for (const line of (await Bun.file(clusters).text()).split("\n")) {
    if (!line) continue;
    const [first, file, offset, length] = line.split("\t");
    blocks.push({
      key: first!.split(" ")[0]!,
      file: file!,
      offset: Number(offset),
      length: Number(length),
    });
  }
  // The block before the first one at `from` may hold its start.
  const start = Math.max(0, blocks.findIndex((block) => block.key >= from) - 1);
  const end = blocks.findIndex((block) => block.key > to);
  const wanted = blocks.slice(start, end === -1 ? blocks.length : end);
  console.log(`${crawl}: ${wanted.length} of ${blocks.length} blocks`);
  const files: string[] = [];
  // Blocks are stored one after another, so each index file is one range request.
  for (const name of new Set(wanted.map((block) => block.file))) {
    const inFile = wanted.filter((block) => block.file === name);
    const first = inFile[0]!;
    const last = inFile.at(-1)!;
    const file = `${directory}/${crawl}.${name}.${first.offset}`;
    files.push(
      await download(`${base}/${name}`, file, [
        first.offset,
        last.offset + last.length,
      ]),
    );
  }
  return {
    indexLines: blocks.length * LINES_PER_BLOCK,
    captures: inRange(files, from, to),
  };
}

/** The index stores a pointer for every 3,000 of its lines. */
const LINES_PER_BLOCK = 3000;

async function* inRange(
  files: string[],
  from: string,
  to: string,
): AsyncGenerator<Capture> {
  for (const file of files) {
    for await (const line of gzipLines(file)) {
      if (!line) continue;
      const key = line.slice(0, line.indexOf(" "));
      if (key >= from && key <= to) yield capture(line);
    }
  }
}
