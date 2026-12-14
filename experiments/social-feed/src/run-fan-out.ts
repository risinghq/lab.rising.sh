/** One worker that adds posts to lists until it is stopped. */
import { RedisClient, SQL } from "bun";
import { FanOut, type FanOutOptions } from "./fan-out";
import { Lists } from "./lists";

export interface FanOutSettings extends FanOutOptions {
  database: string;
  redis: string;
}

const PAUSE_MS = 50;

const settings: FanOutSettings = JSON.parse(Bun.env.SETTINGS!);
const sql = new SQL(settings.database, { max: 1 });
const fanOut = new FanOut(sql, await Lists.open(new RedisClient(settings.redis)), settings);

process.send?.("ready");
while (true) {
  const posts = await fanOut.round().catch((error) => {
    console.error(error);
    return 0;
  });
  if (posts === 0) await Bun.sleep(PAUSE_MS);
}
