/** One process of a bot that reads pastes it was never sent the links of. */
import { newId } from "../src/id";

export interface BotSettings {
  base: string;
  /** Walks the numbers 1, 2, 3, or guesses links. */
  mode: "count" | "guess";
  /** This process takes every `stride`th number from `first`. */
  first: number;
  stride: number;
  workers: number;
  seconds: number;
}

export interface BotResult {
  statuses: Record<number, number>;
  bytes: number;
}

const settings: BotSettings = JSON.parse(Bun.argv[2]!);
const statuses: Record<number, number> = {};
let bytes = 0;
let next = settings.first;

const startAt = await new Promise<number>((resolve) => {
  process.once("message", resolve);
  process.send!("ready");
});
await Bun.sleep(Math.max(0, startAt - Date.now()));
const end = startAt + settings.seconds * 1000;
await Promise.all(
  Array.from({ length: settings.workers }, async () => {
    while (Date.now() < end) {
      const path = settings.mode === "count" ? `/n/${(next += settings.stride) - settings.stride}` : `/p/${newId()}`;
      const response = await fetch(settings.base + path);
      bytes += (await response.arrayBuffer()).byteLength;
      statuses[response.status] = (statuses[response.status] ?? 0) + 1;
    }
  }),
);
process.send!({ statuses, bytes } satisfies BotResult);
