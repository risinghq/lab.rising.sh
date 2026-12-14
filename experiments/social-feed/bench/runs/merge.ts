import { FAMOUS, type Lab } from "../lab";
import { visits } from "./reads";

const GROUP = 1000;
const PER_SECOND = 2500;

/** The cost of a page when the person follows many famous people, whose posts are added on read. */
export async function merge(lab: Lab) {
  const result: Record<number, object> = {};
  let from = FAMOUS + 1;
  for (const famous of [0, 5, 20, 50]) {
    const to = from + GROUP - 1;
    await lab.sql`DELETE FROM follows WHERE follower BETWEEN ${from} AND ${to} AND author <= ${FAMOUS}`;
    await lab.sql`
      INSERT INTO follows SELECT person, author
      FROM generate_series(${from}::int, ${to}::int) person, generate_series(1, ${famous}::int) author`;
    await lab.clear();
    await lab.buildLists(from, to);
    result[famous] = await visits(lab, PER_SECOND, { way: "feed", from, to });
    from += GROUP;
  }
  return result;
}
