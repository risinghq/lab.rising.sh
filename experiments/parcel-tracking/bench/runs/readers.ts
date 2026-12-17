import { Load } from "@lab/bench-kit/load";
import type { SQL } from "bun";
import { coresUsed } from "../cpu";
import type { Lab } from "../lab";
import type { Traffic } from "../loader";
import { APP_PORT } from "../ports";
import { READS } from "../settings";
import { replayJourneys } from "./ingest";

const LOADER = new URL("../loader.ts", import.meta.url);
type Path = "history" | "answer";

/**
 * Customers open the pages of random parcels among millions. The page reads either every
 * scan of the parcel, or the history kept ready in one row. Each is read twice, because
 * the first pass also brings the table from disk into memory.
 */
export async function readers(lab: Lab) {
  await fill(lab);
  const passes: { path: Path; pass: number; result: Awaited<ReturnType<typeof read>> }[] = [];
  for (const pass of [1, 2])
    for (const path of ["history", "answer"] as const) passes.push({ path, pass, result: await read(lab, path) });
  const [sizes] = await lab.sql`
    SELECT pg_total_relation_size('read_scans')::bigint AS scans, pg_total_relation_size('read_parcels')::bigint AS ready`;
  return {
    parcels: READS.parcels,
    megabytes: { everyScan: megabytes(sizes.scans), ready: megabytes(sizes.ready) },
    passes,
  };
}

async function read(lab: Lab, path: Path) {
  const app = await lab.server("none");
  let load: Load | undefined;
  try {
    load = await Load.open<Traffic>({
      loader: LOADER,
      cpus: lab.cpus.load,
      port: APP_PORT,
      connections: READS.connections,
      perSecond: READS.perSecond,
      warmSeconds: READS.warmSeconds,
      seconds: READS.seconds,
      traffic: { kind: "read", path, parcels: READS.parcels },
    });
    const { startAt, result } = load.run();
    const cores = await coresUsed(lab, app, startAt + READS.warmSeconds * 1000, READS.seconds);
    const { statuses, latency, lag } = await result;
    const failed = Object.keys(statuses).filter((status) => status !== "200");
    if (failed.length) throw new Error(`${path} pages answered ${JSON.stringify(statuses)}`);
    return {
      statuses,
      latencyMs: { p50: latency.at(0.5), p99: latency.at(0.99) },
      loadLagP99Ms: lag.at(0.99),
      cores,
    };
  } finally {
    await load?.close();
    await app.stop();
  }
}

/**
 * Millions of parcels, each a copy of one replayed journey. The scans go in by kind, so a
 * parcel's six rows sit on pages far apart, as they would when each arrives hours after
 * the last. A second sitting finds the tables full.
 */
async function fill(lab: Lab): Promise<void> {
  const { sql } = lab;
  const [{ full }] = await sql`SELECT EXISTS (SELECT 1 FROM read_parcels) AS full`;
  if (full) return;
  const all = await replayJourneys(lab);
  await sql`CREATE TABLE IF NOT EXISTS template (t int NOT NULL, kind smallint NOT NULL, at float8 NOT NULL)`;
  await sql`TRUNCATE template`;
  const t = all.flatMap((scans, i) => scans.map(() => i));
  const flat = all.flat();
  await sql`
    INSERT INTO template SELECT * FROM unnest(
      ${t}::int[], ${flat.map(({ kind }) => kind)}::smallint[], ${flat.map(({ scannedAt }) => scannedAt)}::float8[])`;
  await sql`CREATE INDEX IF NOT EXISTS template_t ON template (t, kind)`;
  await sql`ANALYZE template`;
  for (const { kind } of all[0]!) {
    console.log(`  scans of kind ${kind}`);
    await fillKind(sql, kind, all.length);
  }
  console.log("  ready histories");
  await sql`
    INSERT INTO read_parcels
    SELECT p, a.answer FROM generate_series(1, ${READS.parcels}::int) p
    JOIN (
      SELECT t, json_agg(json_build_object('kind', kind, 'at', at) ORDER BY at)::text AS answer
      FROM template GROUP BY t
    ) a ON a.t = p % ${all.length}::int`;
  console.log("  index");
  await sql`CREATE INDEX IF NOT EXISTS read_scans_parcel ON read_scans (parcel_id, scanned_at)`;
  await sql`VACUUM ANALYZE read_scans, read_parcels`;
  // The fill leaves gigabytes to write. Written now, they do not slow the runs that follow.
  await sql`CHECKPOINT`;
  Bun.spawnSync(["sync"]);
}

const fillKind = (sql: SQL, kind: number, journeys: number) => sql`
  INSERT INTO read_scans
  SELECT p, t.kind, to_timestamp(t.at)
  FROM generate_series(1, ${READS.parcels}::int) p
  JOIN template t ON t.t = p % ${journeys}::int AND t.kind = ${kind}
  ORDER BY p`;

const megabytes = (bytes: number | bigint) => Math.round(Number(bytes) / 2 ** 20);
