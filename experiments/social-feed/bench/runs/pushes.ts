import { cpuTimeUs } from "@lab/bench-kit/usage";
import { Ids } from "../../src/ids";
import { LENGTH, Lists, listOf } from "../../src/lists";
import { FAMOUS, type Lab, PEOPLE } from "../lab";
import { rounded, startWorkers, untilSpread } from "../processes";

const BATCH = 200;
const BATCHES = 3000;
const POSTS = 10_000;

/** The cost of adding a post to one list, and how many a worker adds in a second. */
export async function pushes(lab: Lab) {
  const ids = new Ids(63);
  const lists = await Lists.open(lab.redis);
  const someone = () => FAMOUS + 1 + Math.floor(Math.random() * (PEOPLE - FAMOUS));

  await lab.clear();
  const ways: Record<string, (person: number[]) => Promise<unknown>> = {
    sortedSet: (people) => {
      const id = String(ids.next());
      return Promise.all(
        people.flatMap((person) => [
          lab.redis.send("ZADD", [listOf(person), id, id]),
          lab.redis.send("ZREMRANGEBYRANK", [listOf(person), "0", "-801"]),
        ]),
      );
    },
    list: (people) => lists.push(ids.next(), people),
  };
  const redis: Record<string, object> = {};
  for (const [name, push] of Object.entries(ways)) {
    await fill(lab, name === "list" ? LENGTH : 800, name === "list");
    const [cpu, began] = [cpuTimeUs([lab.redisServer.pid]), performance.now()];
    for (let i = 0; i < BATCHES; i++) await push(Array.from({ length: BATCH }, someone));
    const seconds = (performance.now() - began) / 1000;
    redis[name] = {
      perSecond: Math.round((BATCH * BATCHES) / seconds),
      redisUs: rounded((cpuTimeUs([lab.redisServer.pid]) - cpu) / BATCH / BATCHES),
    };
    await lab.clear();
  }

  await lab.buildLists();
  const workers: Record<number, object> = {};
  for (const processes of [1, 2, 4, 8]) {
    const adds = await backlog(lab, ids);
    const cpu = cpuTimeUs([lab.redisServer.pid]);
    const began = performance.now();
    const running = await startWorkers(lab, processes, { takesTurns: true });
    await untilSpread(lab, 600);
    workers[processes] = {
      perSecond: Math.round(adds / ((performance.now() - began) / 1000)),
      redisUs: rounded((cpuTimeUs([lab.redisServer.pid]) - cpu) / adds),
    };
    await running.stop();
  }
  return { redis, workers };
}

/** Posts by random people, all waiting. Returns the number of lists they go to. */
async function backlog(lab: Lab, ids: Ids): Promise<number> {
  const posts = Array.from({ length: POSTS }, () => ids.next());
  await lab.sql`
    INSERT INTO fan_out (post_id, author)
    SELECT id, ${FAMOUS}::int + 1 + floor(random() * ${PEOPLE - FAMOUS}::int)::int
    FROM unnest(${`{${posts.join(",")}}`}::bigint[]) id`;
  const [{ adds }] = await lab.sql`
    SELECT count(*)::int AS adds FROM fan_out JOIN follows USING (author)`;
  return adds + POSTS;
}

/** Gives everybody a full list, without asking Postgres. */
async function fill(lab: Lab, length: number, list: boolean): Promise<void> {
  const ids = Array.from({ length }, (_, i) => String(1e15 - i));
  const values = list ? ids : ids.flatMap((id) => [id, id]);
  for (let person = FAMOUS + 1; person <= PEOPLE; person += 100)
    await Promise.all(
      Array.from({ length: 100 }, (_, i) =>
        lab.redis.send(list ? "RPUSH" : "ZADD", [listOf(person + i), ...values]),
      ),
    );
}
