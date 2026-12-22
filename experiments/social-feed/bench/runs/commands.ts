import { cpuTimeUs } from "@lab/bench-kit/usage";
import { Ids } from "../../src/ids";
import { Lists } from "../../src/lists";
import { fillLists } from "../fill-lists";
import { FAMOUS, type Lab, PEOPLE } from "../lab";
import { rounded } from "../processes";

const SIZES = [200, 1000];
/** As many posts as go out together when the famous accounts write. */
const POSTS = 20;
/** Commands on their way at any moment, so Redis never waits for this process. */
const IN_FLIGHT = 8;
const ADDS = 4_000_000;

/**
 * What makes a large post cheaper to spread: more lists in one command, or
 * posts that go to the same lists one after another?
 */
export async function commands(lab: Lab) {
  const lists = await Lists.open(lab.redis);
  await lab.clear();
  await fillLists(lab);
  const result: Record<string, object> = {};
  for (const size of SIZES) {
    result[size] = {
      otherLists: await adds(lab, lists, size, 1),
      sameLists: await adds(lab, lists, size, POSTS),
    };
  }
  await lab.clear();
  return result;
}

/** Adds posts with `size` lists a command, and `posts` posts to the same lists in turn. */
async function adds(lab: Lab, lists: Lists, size: number, posts: number) {
  const ids = new Ids(63);
  const count = ADDS / size;
  let next = 0;
  let people: number[] = [];
  const send = async () => {
    while (next < count) {
      if (next++ % posts === 0) people = Array.from({ length: size }, someone);
      await lists.push(ids.next(), people);
    }
  };
  const cpu = cpuTimeUs([lab.redisServer.pid]);
  const began = performance.now();
  await Promise.all(Array.from({ length: IN_FLIGHT }, send));
  const seconds = (performance.now() - began) / 1000;
  const redisUs = cpuTimeUs([lab.redisServer.pid]) - cpu;
  return {
    perSecond: Math.round(ADDS / seconds),
    redisUs: rounded(redisUs / ADDS),
    redisBusy: rounded(redisUs / 1e6 / seconds),
  };
}

const someone = () => FAMOUS + 1 + Math.floor(Math.random() * (PEOPLE - FAMOUS));
