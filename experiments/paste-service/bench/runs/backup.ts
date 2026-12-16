import { rmSync, statSync } from "node:fs";
import { STORES, seconds, type Lab } from "../lab";

const BIN = Bun.env.POSTGRES_BIN ?? "/usr/lib/postgresql/18/bin";

/** A day's backup of each database, and the time to make a new copy from it. */
export async function backup(lab: Lab) {
  await lab.ensureFilled();
  const out: Record<string, object> = {};
  for (const store of STORES) {
    const file = `${lab.directory}/${store}.dump`;
    let started = performance.now();
    run([`${BIN}/pg_dump`, "-Fc", "-f", file, "-d", lab.url(store)]);
    const dumpSeconds = seconds(performance.now() - started);
    const dumpBytes = statSync(file).size;
    await lab.postgres.query("postgres", (sql) => sql.unsafe("DROP DATABASE IF EXISTS restored"));
    await lab.postgres.query("postgres", (sql) => sql.unsafe("CREATE DATABASE restored"));
    started = performance.now();
    run([`${BIN}/pg_restore`, "-d", lab.postgres.url("restored"), file]);
    const restoreSeconds = seconds(performance.now() - started);
    await lab.postgres.query("postgres", (sql) => sql.unsafe("DROP DATABASE restored"));
    rmSync(file);
    out[store] = { dumpSeconds, dumpBytes, restoreSeconds };
  }
  return out;
}

function run(command: string[]) {
  const done = Bun.spawnSync(command, { stderr: "pipe" });
  if (!done.success) throw new Error(`${command[0]}: ${done.stderr.toString()}`);
}
