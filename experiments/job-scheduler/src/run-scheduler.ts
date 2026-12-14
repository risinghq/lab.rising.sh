/** One scheduler process. Run two, so that one can die. */
import { SQL } from "bun";
import { dropSilent, startDue } from "./scheduler";

export interface SchedulerSettings {
  database: string;
  batch: number;
  /** How long it waits after a round that was not full. */
  pauseMs: number;
}

const settings: SchedulerSettings = JSON.parse(Bun.env.SETTINGS!);
const sql = new SQL(settings.database, { max: 2 });

/** A full batch means that more are due, so the next round starts at once. */
async function startAll(): Promise<never> {
  while (true) {
    const exact = await startDue(sql, true, settings.batch);
    const flexible = await startDue(sql, false, settings.batch);
    if (Math.max(exact, flexible) < settings.batch)
      await Bun.sleep(settings.pauseMs);
  }
}

async function watchMachines(): Promise<never> {
  while (true) {
    await dropSilent(sql);
    await Bun.sleep(1000);
  }
}

await sql`SELECT 1`;
process.send?.("ready");
await Promise.all([startAll(), watchMachines()]);
