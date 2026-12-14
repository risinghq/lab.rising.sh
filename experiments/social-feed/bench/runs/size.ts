import { LENGTH } from "../../src/lists";
import { idAt } from "../../src/ids";
import type { Lab } from "../lab";
import { rounded } from "../processes";

const PEOPLE = 5000;

/** Memory for one person's list, by its length and the way it is kept. */
export async function size(lab: Lab) {
  await lab.clear();
  const result: Record<string, Record<number, number>> = {};
  for (const [name, command] of Object.entries(COMMANDS)) {
    result[name] = {};
    for (const length of [LENGTH, 800]) {
      const ids = Array.from({ length }, (_, i) => idAt(Date.now()) - i * 9_000_000 - (i % 64));
      const before = await used(lab);
      for (let person = 0; person < PEOPLE; person++)
        await lab.redis.send(...command(`feed:${person}`, ids));
      result[name][length] = rounded(((await used(lab)) - before) / PEOPLE);
      await lab.redis.send("FLUSHALL", []);
    }
  }
  return { bytesAPerson: result };
}

const COMMANDS: Record<string, (key: string, ids: number[]) => [string, string[]]> = {
  sortedSet: (key, ids) => ["ZADD", [key, ...ids.flatMap((id) => [String(id), String(id)])]],
  list: (key, ids) => ["RPUSH", [key, ...ids.map(String)]],
};

async function used(lab: Lab): Promise<number> {
  const info = (await lab.redis.send("INFO", ["memory"])) as string;
  return Number(/used_memory:(\d+)/.exec(info)![1]);
}
