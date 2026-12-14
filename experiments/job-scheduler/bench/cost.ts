import { cpuTimeUs, family } from "@lab/bench-kit/usage";
import type { Lab } from "./lab";

export interface Cost {
  seconds: number;
  /** Postgres CPU time. */
  cpuSeconds: number;
  /** What Postgres wrote to its log. */
  logMb: number;
}

/** What a piece of work costs Postgres. */
export async function cost(lab: Lab, work: () => Promise<unknown>): Promise<Cost> {
  const position = async () =>
    Number((await lab.sql`SELECT pg_wal_lsn_diff(pg_current_wal_insert_lsn(), '0/0') AS bytes`)[0].bytes);
  const processes = family(lab.postgres.pid);
  const [bytes, cpu, began] = [await position(), cpuTimeUs(processes), performance.now()];
  await work();
  const seconds = (performance.now() - began) / 1000;
  return {
    seconds: rounded(seconds),
    cpuSeconds: rounded((cpuTimeUs(processes) - cpu) / 1e6),
    logMb: rounded(((await position()) - bytes) / 1e6),
  };
}

export const rounded = (value: number) => Number(value.toPrecision(3));

/** Opens the pool's connections, so that their processes exist before the counting. */
export const warmUp = (lab: Lab, connections: number) =>
  Promise.all(
    Array.from({ length: connections }, () => lab.sql`SELECT pg_sleep(0.05)`),
  );
