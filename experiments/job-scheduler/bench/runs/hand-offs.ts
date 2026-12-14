import type { RedisClient } from "bun";
import { RedisServer } from "@lab/bench-kit/redis-server";
import { type Run, Worker } from "../../src/worker";
import { cost, rounded, warmUp } from "../cost";
import { type Lab, MIDNIGHT } from "../lab";

const QUEUE = "runs";
const RUNS = MIDNIGHT / 4;
const CONNECTIONS = 32;

/** Fills the table with runs that nobody has taken. */
async function fill(lab: Lab): Promise<void> {
  await lab.clear();
  await lab.sql`
    INSERT INTO runs (job_id, exact, planned_at) SELECT n, true, now() FROM generate_series(1, ${RUNS}::int) n`;
  await lab.sql`VACUUM ANALYZE runs`;
}

/** Puts every run that has no worker in the queue, as the sweep of a scheduler does. */
async function queueFree(lab: Lab, redis: RedisClient): Promise<number> {
  const free = await lab.sql`SELECT id FROM runs WHERE worker IS NULL AND ended_at IS NULL ORDER BY planned_at`;
  for (let from = 0; from < free.length; from += 1000)
    await redis.send("RPUSH", [QUEUE, ...free.slice(from, from + 1000).map(({ id }: { id: string }) => id)]);
  return free.length;
}

/** Takes ids from the queue and claims their runs. Another worker may have had an id before. */
async function takeQueued(lab: Lab, redis: RedisClient, worker: Worker, limit: number) {
  const ids = ((await redis.send("LPOP", [QUEUE, String(limit)])) as string[] | null) ?? [];
  const runs: Run[] = ids.length
    ? await lab.sql`
        UPDATE runs SET worker = ${worker.id}, try = try + 1, started_at = now()
        WHERE id = ANY (${lab.sql.array(ids, "BIGINT")}) AND worker IS NULL AND ended_at IS NULL
        RETURNING id, job_id, try`
    : [];
  return { popped: ids.length, runs };
}

/** Takes and ends every run as fast as the connections can. */
async function empty(lab: Lab, worker: Worker, take: () => Promise<Run[]>) {
  await warmUp(lab, CONNECTIONS);
  let done = 0;
  const line = async () => {
    while (done < RUNS) {
      const runs = await take();
      for (const run of runs) if (await worker.finish(run, "done")) done++;
      if (!runs.length) await Bun.sleep(5);
    }
  };
  const used = await cost(lab, () => Promise.all(Array.from({ length: CONNECTIONS }, line)));
  return { runs: RUNS, perSecond: rounded(RUNS / used.seconds), ...used };
}

/**
 * A long queue, worked off at a steady pace, with a sweep each second that
 * queues every run without a worker.
 */
async function sweeps(lab: Lab, redis: RedisClient) {
  const aSecond = RUNS / 20;
  const worker = await Worker.join(lab.sql, 86_400);
  let queued = 0;
  let popped = 0;
  let ended = 0;
  const lengths: number[] = [];
  for (let second = 0; ended < RUNS; second++) {
    const began = performance.now();
    queued += await queueFree(lab, redis);
    lengths.push(await redis.llen(QUEUE));
    for (let room = aSecond; room > 0 && ended < RUNS; ) {
      const took = await takeQueued(lab, redis, worker, Math.min(500, room));
      popped += took.popped;
      ended += took.runs.length;
      room -= took.runs.length;
      if (!took.popped) break;
    }
    await Bun.sleep(Math.max(0, began + 1000 - performance.now()));
  }
  const left = await redis.llen(QUEUE);
  await redis.del(QUEUE);
  return { runs: RUNS, takenASecond: aSecond, queued, popped, left, queueLengths: lengths };
}

/** How a run gets from the scheduler to a worker: over Redis, or straight from the table. */
export async function handOffs(lab: Lab) {
  const server = await RedisServer.start("/tmp/job-scheduler-redis", lab.cpus.app.slice(0, 2));
  const redis = server.client;
  const results: Record<string, unknown> = {};
  try {
    for (const limit of [1, 10, 100]) {
      await fill(lab);
      const fromTable = await Worker.join(lab.sql, 86_400);
      results[`table, ${limit} at a time`] = await empty(lab, fromTable, () => fromTable.take(limit));
      await fill(lab);
      await queueFree(lab, redis);
      const fromQueue = await Worker.join(lab.sql, 86_400);
      results[`Redis, ${limit} at a time`] = await empty(
        lab,
        fromQueue,
        async () => (await takeQueued(lab, redis, fromQueue, limit)).runs,
      );
    }
    await fill(lab);
    results.sweeps = await sweeps(lab, redis);
  } finally {
    await server.stop();
  }
  return results;
}
