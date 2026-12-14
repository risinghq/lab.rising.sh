import { Servers } from "@lab/bench-kit/servers";
import type { SchedulerSettings } from "../src/run-scheduler";
import type { WorkerSettings } from "../src/run-worker";
import type { Lab } from "./lab";

export const startSchedulers = (
  lab: Lab,
  processes: number,
  settings: Omit<SchedulerSettings, "database">,
) =>
  Servers.start({
    main: new URL("../src/run-scheduler.ts", import.meta.url),
    processes,
    cpus: lab.cpus.app,
    settings: { database: lab.url, ...settings },
  });

export const startWorkers = (
  lab: Lab,
  processes: number,
  settings: Omit<WorkerSettings, "database">,
) =>
  Servers.start({
    main: new URL("../src/run-worker.ts", import.meta.url),
    processes,
    cpus: lab.cpus.load,
    settings: { database: lab.url, ...settings },
  });

/** Waits until the query says true. */
export async function until(check: () => Promise<boolean>, seconds: number): Promise<void> {
  const last = performance.now() + seconds * 1000;
  while (!(await check())) {
    if (performance.now() > last) throw new Error("It took too long");
    await Bun.sleep(250);
  }
}
