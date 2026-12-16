import { shares, type Shares } from "@lab/bench-kit/machine";
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { basename } from "node:path";
import { countStocks, extract, type Check } from "../src/orders";
import { loadStream, saveStream, type SharedStream } from "../src/stream";
import { ITCH_DAY, STOCKS } from "./settings";

const DOWNLOAD_ATTEMPTS = 3;

export interface Stock {
  symbol: string;
  /** Messages for this stock in the day's feed that change its book. */
  messages: number;
  check: Check;
  /** Changes of the best bid or offer in each second of the day. */
  topChanges: number[];
  stream: SharedStream;
  /** Where the stream lies on disk, for a process of its own to load. */
  path: string;
}

/** The day's busiest stocks as streams of orders, read once from Nasdaq's file and kept on disk. */
export class Lab {
  private constructor(
    readonly directory: string,
    readonly cpus: Shares,
    readonly day: { file: string; stocks: number; messages: number },
    readonly stocks: Stock[],
  ) {}

  static async open(directory: string): Promise<Lab> {
    mkdirSync(directory, { recursive: true });
    const file = Bun.env.ITCH_FILE ?? (await download(directory));
    // The 2 is the saved layout's version; a new layout gets a new folder.
    const cache = `${directory}/streams2-${basename(file)}-${STOCKS}`;
    if (!existsSync(`${cache}/stocks.json`)) await prepare(file, cache);
    const { day, stocks } = await Bun.file(`${cache}/stocks.json`).json();
    for (const stock of stocks) {
      stock.path = `${cache}/${stock.symbol}`;
      stock.stream = await loadStream(stock.path);
    }
    return new Lab(directory, shares(), day, stocks);
  }
}

/** Counts every stock, keeps the busiest, and checks our book against each of their trades. */
async function prepare(file: string, cache: string): Promise<void> {
  mkdirSync(cache, { recursive: true });
  console.log("counting the stocks in", file);
  const counts = await countStocks(file);
  const chosen = counts.slice(0, STOCKS);
  console.log("turning", chosen.map((stock) => stock.symbol).join(" "), "into streams");
  const extracted = await extract(file, chosen);
  const stocks = [];
  for (const [n, { stream, check, topChanges }] of extracted.entries()) {
    await saveStream(`${cache}/${stream.symbol}`, stream);
    stocks.push({ symbol: stream.symbol, messages: chosen[n]!.messages, check, topChanges: [...topChanges] });
  }
  const day = {
    file: basename(file),
    stocks: counts.filter((stock) => stock.messages > 0).length,
    messages: counts.reduce((total, stock) => total + stock.messages, 0),
  };
  await Bun.write(`${cache}/stocks.json`, JSON.stringify({ day, stocks }));
}

async function download(directory: string): Promise<string> {
  const file = `${directory}/${basename(decodeURIComponent(ITCH_DAY))}`;
  if (existsSync(file)) return file;
  for (let attempt = 1; attempt <= DOWNLOAD_ATTEMPTS; attempt++) {
    console.log(`downloading ${ITCH_DAY}, attempt ${attempt}`);
    const curl = Bun.spawn(
      ["curl", "-s", "--fail", "-C", "-", "--speed-limit", "1024", "--speed-time", "60", "-A", "lab-bench/1.0", "-o", `${file}.part`, ITCH_DAY],
      { stdout: "inherit", stderr: "inherit" },
    );
    if ((await curl.exited) === 0) {
      renameSync(`${file}.part`, file);
      return file;
    }
  }
  throw new Error(`could not download ${ITCH_DAY}`);
}
