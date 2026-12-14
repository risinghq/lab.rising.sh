import { App } from "../../src/app";
import { FAMOUS, type Lab, PEOPLE } from "../lab";
import { startWorkers, untilSpread } from "../processes";

const ROUNDS = 20;
const READERS = 2000;
const PAGE = 20;

/**
 * Workers die, lists disappear, and people write, delete, follow and stop
 * following, all at once. Afterwards every feed must be what Postgres says.
 */
export async function killed(lab: Lab) {
  await lab.clear();
  const readers = Array.from({ length: READERS }, (_, i) => FAMOUS + 1 + i);
  await lab.buildLists(readers[0], readers.at(-1));
  const app = await App.open({
    ...lab.addresses,
    connections: 16,
    builds: { atOnce: 16, mayWait: Infinity },
  });
  const one = <T>(of: T[]) => of[Math.floor(Math.random() * of.length)]!;
  const anyone = () => 1 + Math.floor(Math.random() * PEOPLE);
  const followSomeone = async () => {
    const [reader, author] = [one(readers), anyone()];
    if (reader !== author) await app.follow(reader, author);
    counts.follows++;
  };
  const written: number[] = [];
  const counts = { posts: 0, deleted: 0, follows: 0, listsLost: 0, workersKilled: 0 };

  const actions: [times: number, act: () => Promise<unknown>][] = [
    [40, async () => (written.push((await app.write(anyone(), "Text")).id), counts.posts++)],
    [10, async () => written.length && (await app.remove(one(written)), counts.deleted++)],
    [10, followSomeone],
    [10, async () => {
      const reader = one(readers);
      await app.unfollow(reader, one(await app.posts.following(reader)));
    }],
    [5, async () => (await app.lists.forget(one(readers)), counts.listsLost++)],
    [200, () => app.feed.page(one(readers))],
  ];
  for (let round = 0; round < ROUNDS; round++) {
    const workers = await startWorkers(lab, 4, { takesTurns: true, followers: 20 });
    const acts = actions.flatMap(([times, act]) => Array.from({ length: times }, act));
    const work = Promise.all(acts);
    await Bun.sleep(Math.random() * 100);
    await workers.stop();
    counts.workersKilled += 4;
    await work;
  }
  const workers = await startWorkers(lab, 4, { takesTurns: true });
  await untilSpread(lab, 60);
  await workers.stop();
  // The famous people's posts are up to a second old.
  await Bun.sleep(1100);

  let wrongFeeds = 0;
  for (const reader of readers) {
    const following = await app.posts.following(reader);
    let before = Number.MAX_SAFE_INTEGER;
    for (let page = 0; page < 3; page++) {
      const shown = (await app.feed.page(reader, before)).map(({ id }) => id);
      const expected = await app.posts.newest(following, before, PAGE);
      if (shown.join() !== expected.join()) {
        wrongFeeds++;
        break;
      }
      before = shown.at(-1) ?? 0;
    }
  }
  await app.close();
  return { ...counts, feedsChecked: READERS, wrongFeeds };
}
