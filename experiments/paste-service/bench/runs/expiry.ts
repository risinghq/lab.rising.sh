import type { SQL } from "bun";
import { Histogram } from "@lab/bench-kit/histogram";
import { readPaste } from "../../src/read";
import { seconds, sizes, STORES, type Lab, type Store } from "../lab";
import { timed } from "../timed";

const CHECKED = 1000;
const BATCH = 10_000;
const READERS = 8;
const IDLE_SECONDS = 30;

/**
 * Pastes past their date, read before any job removed them, then the job
 * itself in both stores. It deletes rows, so the next run fills again.
 */
export async function expiry(lab: Lab) {
  await lab.ensureFilled();
  const sql = lab.sql.inline;
  try {
    const statuses = async (where: string) => {
      const rows = await sql.unsafe(`SELECT id FROM pastes WHERE ${where} LIMIT ${CHECKED}`);
      const counted: Record<number, number> = {};
      for (const { id } of rows) {
        const { status } = await readPaste(sql, id);
        counted[status] = (counted[status] ?? 0) + 1;
      }
      return counted;
    };
    const beforeTheJob = {
      ended: await statuses("expires <= now()"),
      live: await statuses("expires IS NULL OR expires > now()"),
    };
    const started = performance.now();
    const [{ ended }] = await findEnded(sql);
    const findMsWithoutIndex = Number((performance.now() - started).toPrecision(3));
    const out: Record<string, object> = {};
    for (const store of STORES) out[store] = await cleanup(lab, store);
    const sweepEverySecond = await timed(100, () => deleteBatch(sql));
    return {
      ended,
      beforeTheJob,
      findMsWithoutIndex,
      ...out,
      sweepEverySecond,
    };
  } finally {
    lab.spoil();
  }
}

const findEnded = (sql: SQL) => sql`SELECT count(*)::int AS ended FROM pastes WHERE expires <= now()`;

const deleteBatch = (sql: SQL) => sql`DELETE FROM pastes WHERE id IN (SELECT id FROM pastes WHERE expires <= now() LIMIT ${BATCH})`;

/** Indexes the dates, then deletes what ended in batches while readers keep reading. */
async function cleanup(lab: Lab, store: Store) {
  const sql = lab.sql[store];
  let started = performance.now();
  await sql.unsafe("CREATE INDEX pastes_expires ON pastes (expires) WHERE expires IS NOT NULL");
  const indexSeconds = seconds(performance.now() - started);
  const [{ bytes: indexBytes }] = await sql`SELECT pg_relation_size('pastes_expires')::bigint AS bytes`;
  const findWithIndex = await timed(20, () => findEnded(sql));
  const before = await sizes(sql);

  // One pass first, so the readers find the same warm pages with and without the job.
  await reading(lab, store, async () => {}, true);
  const idle = await reading(lab, store, () => Bun.sleep(IDLE_SECONDS * 1000));
  const blocksBefore = await blocks(sql);
  let deleted = 0;
  const during = await reading(lab, store, async () => {
    for (;;) {
      const done = await deleteBatch(sql);
      if (!done.count) break;
      deleted += done.count;
    }
  });
  const blocksAfter = await blocks(sql);
  const afterDelete = await sizes(sql);
  started = performance.now();
  await sql.unsafe("VACUUM pastes");
  const vacuumSeconds = seconds(performance.now() - started);
  return {
    index: { seconds: indexSeconds, bytes: Number(indexBytes) },
    findWithIndex,
    deleted,
    seconds: during.seconds,
    rowsPerSecond: Math.round(deleted / during.seconds),
    // Blocks Postgres asked the disk or the system's file cache for, and blocks it had in its own memory.
    blocksRead: blocksAfter.read - blocksBefore.read,
    blocksHit: blocksAfter.hit - blocksBefore.hit,
    readWaitSeconds: seconds(blocksAfter.readMs - blocksBefore.readMs),
    readsIdle: idle.latency,
    readsDuringCleanup: during.latency,
    vacuumSeconds,
    sizes: { before, afterDelete, afterVacuum: await sizes(sql) },
  };
}

async function blocks(sql: SQL) {
  const [row] = await sql`
    SELECT blks_read::bigint AS read, blks_hit::bigint AS hit, blk_read_time AS "readMs"
    FROM pg_stat_database WHERE datname = current_database()`;
  return {
    read: Number(row.read),
    hit: Number(row.hit),
    readMs: Number(row.readMs),
  };
}

/**
 * Reads pastes from several connections for as long as the work takes. With
 * `once`, each reader stops after one pass over the samples.
 */
async function reading(lab: Lab, store: Store, work: () => Promise<unknown>, once = false) {
  const samples = lab.samples[store];
  const latency = new Histogram();
  let done = false;
  const readers = Array.from({ length: READERS }, async (_, reader) => {
    for (let i = reader; once ? i < samples.length : !done; i += READERS) {
      const started = performance.now();
      await readPaste(lab.sql[store], samples[i % samples.length]!.id);
      latency.add(performance.now() - started);
    }
  });
  const started = performance.now();
  await work();
  if (once) await Promise.all(readers);
  const ms = performance.now() - started;
  done = true;
  await Promise.all(readers);
  return {
    seconds: seconds(ms),
    latency: {
      reads: latency.count,
      p50: latency.at(0.5),
      p99: latency.at(0.99),
    },
  };
}
