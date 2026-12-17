import type { Servers } from "@lab/bench-kit/servers";
import { cpuTimeUs, family } from "@lab/bench-kit/usage";
import type { Lab } from "./lab";

/** Cores each side used between two moments. */
export async function coresUsed(lab: Lab, app: Servers, from: number, seconds: number) {
  const read = () => ({ app: cpuTimeUs(app.pids), postgres: cpuTimeUs(family(lab.postgres.pid)) });
  await Bun.sleep(from - Date.now());
  const start = read();
  await Bun.sleep(from + seconds * 1000 - Date.now());
  const end = read();
  const cores = (us: number) => Number((us / 1e6 / seconds).toFixed(2));
  return { app: cores(end.app - start.app), postgres: cores(end.postgres - start.postgres) };
}
