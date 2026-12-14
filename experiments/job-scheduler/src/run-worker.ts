/** One worker machine. Its jobs wait for a while and then write to a store. */
import { SQL } from "bun";
import { type Run, Worker } from "./worker";

export interface WorkerSettings {
  database: string;
  /** How many runs it works on at once. */
  slots: number;
  jobMs: number;
  /** The machine is given up after this long without a report. It reports three times in it. */
  silentSeconds: number;
  /** How long it waits when nothing is free. */
  pauseMs: number;
  /** Writes each job's output to the `outputs` table, with its try. */
  writes: boolean;
}

const settings: WorkerSettings = JSON.parse(Bun.env.SETTINGS!);
const sql = new SQL(settings.database, { max: 16 });
let worker = await Worker.join(sql, settings.silentSeconds);
let free = settings.slots;

async function work(by: Worker, run: Run): Promise<void> {
  await Bun.sleep(settings.jobMs);
  if (settings.writes) await write(run);
  await by.finish(run, "done");
  free++;
}

/** The store keeps the output of the highest try it has seen. */
const write = (run: Run) => sql`
  INSERT INTO outputs (run_id, try) VALUES (${run.id}, ${run.try})
  ON CONFLICT (run_id) DO UPDATE SET try = excluded.try, writes = outputs.writes + 1
  WHERE outputs.try < excluded.try`;

async function takeAll(): Promise<never> {
  while (true) {
    const by = worker;
    const runs = free ? await by.take(Math.min(free, 200)).catch(() => []) : [];
    free -= runs.length;
    for (const run of runs) void work(by, run);
    if (!runs.length) await Bun.sleep(settings.pauseMs);
  }
}

/** A machine that was given up starts again as a new one. Its old runs end as refused. */
async function reportAlways(): Promise<never> {
  while (true) {
    await Bun.sleep((settings.silentSeconds * 1000) / 3);
    if (!(await worker.report()))
      worker = await Worker.join(sql, settings.silentSeconds);
  }
}

process.send?.("ready");
await Promise.all([takeAll(), reportAlways()]);
