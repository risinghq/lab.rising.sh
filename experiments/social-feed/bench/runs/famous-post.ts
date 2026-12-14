import { App } from "../../src/app";
import { timeOf } from "../../src/ids";
import { FAMOUS, type Lab, PEOPLE } from "../lab";
import { rounded, startWorkers, untilSpread } from "../processes";

const ACCOUNTS = 20;
const PER_SECOND = 100;
const SECONDS = 20;
const WORKERS = 4;

const WAYS = {
  /** A post keeps its place in front until everybody has it. */
  inFront: { takesTurns: false, famous: false },
  turns: { takesTurns: true, famous: false },
  /** The posts stay out of the lists, and readers fetch them. */
  onRead: { takesTurns: true, famous: true },
};

/** Twenty accounts that everybody follows write at the same moment. What happens to the other posts? */
export async function famousPost(lab: Lab) {
  const first = FAMOUS + 1;
  const last = FAMOUS + ACCOUNTS;
  await lab.sql`
    INSERT INTO follows SELECT person, author
    FROM generate_series(1, ${PEOPLE}::int) person, generate_series(${first}::int, ${last}::int) author
    WHERE person <> author ON CONFLICT DO NOTHING`;
  await lab.sql`ANALYZE follows`;
  const result: Record<string, object> = {};
  for (const [name, { takesTurns, famous }] of Object.entries(WAYS)) {
    await lab.sql`UPDATE people SET famous = ${famous} WHERE id BETWEEN ${first} AND ${last}`;
    await lab.clear();
    await lab.buildLists();
    result[name] = await posts(lab, takesTurns, [first, last]);
  }
  await lab.sql`UPDATE people SET famous = false WHERE id BETWEEN ${first} AND ${last}`;
  return result;
}

async function posts(lab: Lab, takesTurns: boolean, [first, last]: [number, number]) {
  const builds = { atOnce: 1, mayWait: 0 };
  const app = await App.open({ ...lab.addresses, connections: 32, builds });
  const workers = await startWorkers(lab, WORKERS, { takesTurns });
  const [normal, popular]: [number[], number[]] = [[], []];
  const writes: Promise<unknown>[] = [];
  const began = performance.now();
  for (let n = 0; n < PER_SECOND * SECONDS; n++) {
    await Bun.sleep(began + (n * 1000) / PER_SECOND - performance.now());
    const author = last + 1 + Math.floor(Math.random() * (PEOPLE - last));
    writes.push(app.write(author, "A normal post").then(({ id }) => normal.push(id)));
    if (n === (PER_SECOND * SECONDS) / 4)
      for (let author = first; author <= last; author++)
        writes.push(app.write(author, "A popular post").then(({ id }) => popular.push(id)));
  }
  await Promise.all(writes);
  await untilSpread(lab, 600);
  const result = { normal: await delays(lab, normal), popular: await delays(lab, popular) };
  await workers.stop();
  await app.close();
  return result;
}

/** Seconds from the writing of a post until the last follower has it. */
async function delays(lab: Lab, ids: number[]) {
  const rows: { id: string; at: Date }[] = await lab.sql`
    SELECT id, in_lists_at AS at FROM posts
    WHERE id = ANY(${`{${ids.join(",")}}`}::bigint[]) AND in_lists_at IS NOT NULL`;
  if (!rows.length) return null;
  const sorted = rows
    .map(({ id, at }) => (at.getTime() - timeOf(Number(id))) / 1000)
    .sort((a, b) => a - b);
  const at = (share: number) => rounded(sorted[Math.ceil(sorted.length * share) - 1]!);
  return { posts: sorted.length, p50: at(0.5), p99: at(0.99), longest: at(1) };
}
