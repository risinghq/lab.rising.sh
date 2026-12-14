import { family } from "@lab/bench-kit/usage";
import type { SQL } from "bun";
import { toE7 } from "../../src/place";
import type { Lab } from "../lab";
import { sendSearches } from "../probe";
import { PORT } from "../server-address";

const EDITS = 30;
const LOAD = 5000;
const MISSED = { transactions: 1000, places: 100 };
const FROZEN_MS = 10_000;
const PATIENCE_MS = 60_000;
/** Far from land, so a place that moves here is alone. */
const OCEAN = { lat: -48.9, lng: -123.4 };

/** How an edit reaches the searches, and what happens when Postgres does not answer. */
export async function edits(lab: Lab) {
  const followed = <T>(work: (sql: SQL) => Promise<T>) =>
    lab.postgres.server.query("followed", work);
  const editor = new Editor(followed);

  let machine = await lab.startFollowing();
  const idle = await editor.delays(EDITS);
  const logBytesPerEdit = await followed(logPerEdit);
  const busyDelays: number[][] = [];
  const busy = await sendSearches(lab, machine, {
    perSecond: LOAD,
    seconds: 60,
    meanwhile: async () => void busyDelays.push(await editor.delays(EDITS)),
  });

  let afterFreezeMs = 0;
  const frozen = await sendSearches(lab, machine, {
    perSecond: LOAD,
    seconds: 30,
    meanwhile: async () => {
      const postgres = family(lab.postgres.server.pid);
      const signal = (name: "SIGSTOP" | "SIGCONT") =>
        postgres.forEach((pid) => process.kill(pid, name));
      signal("SIGSTOP");
      await Bun.sleep(FROZEN_MS);
      signal("SIGCONT");
      [afterFreezeMs] = (await editor.delays(1)) as [number];
    },
  });
  await machine.stop();

  await followed(moveMany);
  const started = performance.now();
  machine = await lab.startFollowing();
  const startAfterManyMs = Math.round(performance.now() - started);
  await machine.stop();

  return {
    visibleMs: { idle: spread(idle), underLoad: spread(busyDelays.flat()) },
    logBytesPerEdit,
    load: busy,
    frozen: { seconds: FROZEN_MS / 1000, load: frozen, afterFreezeMs },
    missed: {
      changes: MISSED.transactions * MISSED.places,
      startMs: startAfterManyMs,
    },
  };
}

/** Moves places into the ocean one at a time, and waits until a search finds each. */
class Editor {
  private edited = 0;

  constructor(
    private readonly database: <T>(
      work: (sql: SQL) => Promise<T>,
    ) => Promise<T>,
  ) {}

  async delays(count: number): Promise<number[]> {
    const delays: number[] = [];
    for (let i = 0; i < count; i++) delays.push(await this.delay());
    return delays;
  }

  private async delay(): Promise<number> {
    const id = ++this.edited;
    // About a kilometre from the one before, and searches look 100 m around.
    const lat = OCEAN.lat + id * 0.01;
    const name = `Edit ${crypto.randomUUID()}`;
    await this.database(
      (sql) => sql`
        UPDATE places SET name = ${name}, lat_e7 = ${toE7(lat)}, lng_e7 = ${toE7(OCEAN.lng)}
        WHERE id = ${id}`,
    );
    const committed = performance.now();
    while (performance.now() - committed < PATIENCE_MS) {
      const answer = await fetch(
        `http://127.0.0.1:${PORT}/places/nearby?lat=${lat}&lng=${OCEAN.lng}&radius=100`,
      );
      if ((await answer.text()).includes(name))
        return Math.round(performance.now() - committed);
      await Bun.sleep(5);
    }
    throw new Error(`Edit ${id} did not appear`);
  }
}

/** Write-ahead log for one edit, over a thousand edits in transactions of their own. */
async function logPerEdit(sql: SQL): Promise<number> {
  const count = 1000;
  const position = async () =>
    (await sql`SELECT pg_current_wal_lsn() AS at`)[0].at as string;
  const from = await position();
  for (let i = 1; i <= count; i++)
    await sql`UPDATE places SET name = name || '!' WHERE id = ${i * 1000}`;
  const [{ bytes }] =
    await sql`SELECT pg_wal_lsn_diff(${await position()}::pg_lsn, ${from}::pg_lsn)::float8 AS bytes`;
  return Math.round(bytes / count);
}

/** Changes that a machine must catch up with when it starts. */
async function moveMany(sql: SQL): Promise<void> {
  for (let i = 0; i < MISSED.transactions; i++) {
    const first = 100_000 + i * MISSED.places;
    await sql`
      UPDATE places SET lat_e7 = lat_e7 - sign(lat_e7)::int
      WHERE id >= ${first} AND id < ${first + MISSED.places}`;
  }
}

function spread(delays: number[]) {
  const sorted = delays.toSorted((a, b) => a - b);
  return {
    median: sorted[Math.floor(sorted.length / 2)]!,
    max: sorted.at(-1)!,
  };
}
