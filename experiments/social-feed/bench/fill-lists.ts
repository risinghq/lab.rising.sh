import { LENGTH, listOf } from "../src/lists";
import { FAMOUS, type Lab, PEOPLE } from "./lab";

/** Gives everybody a full list, without asking Postgres. */
export const fillLists = (lab: Lab) => fill(lab, "RPUSH", idsOf(LENGTH));

/** The same feeds as sorted sets, with as many ids as that design would keep. */
export const fillSortedSets = (lab: Lab) =>
  fill(lab, "ZADD", idsOf(800).flatMap((id) => [id, id]));

const idsOf = (length: number) => Array.from({ length }, (_, i) => String(1e15 - i));

async function fill(lab: Lab, command: string, values: string[]): Promise<void> {
  for (let person = FAMOUS + 1; person <= PEOPLE; person += 100)
    await Promise.all(
      Array.from({ length: 100 }, (_, i) =>
        lab.redis.send(command, [listOf(person + i), ...values]),
      ),
    );
}
