import { Histogram } from "@lab/bench-kit/histogram";
import type { SQL } from "bun";
import { type Batch, METHODS, type Method, SHOWN } from "../../src/ingest";
import { journeys, type Upload, uploads } from "../journeys";
import type { Lab } from "../lab";
import { DELIVERIES, PICKUPS, REPLAY } from "../settings";

/** Every scan of two weeks, replayed in the order it reaches the server, into each way of storing it. */
export async function ingest(lab: Lab) {
  const all = await replayJourneys(lab);
  const arriving = uploads(all.flat());
  const methods: Partial<Record<Method, Awaited<ReturnType<typeof replay>>>> = {};
  for (const method of Object.keys(METHODS) as Method[]) {
    console.log(`  ${method}`);
    methods[method] = await replay(lab.sql, method, arriving);
  }
  const scans = all.length * all[0]!.length;
  const sent = arriving.reduce((total, { scans }) => total + scans.length, 0);
  return {
    parcels: all.length,
    scans,
    uploads: arriving.length,
    /** Uploads of more than one scan, which a handheld held while it had no signal. */
    held: arriving.filter(({ scans }) => scans.length > 1).length,
    /** Scans that arrived a second time. */
    sentAgain: sent - scans,
    methods,
  };
}

export const replayJourneys = async (lab: Lab) =>
  journeys(
    await lab.download(PICKUPS, "pickup_sh.csv"),
    await lab.download(DELIVERIES, "delivery_sh.csv"),
    REPLAY.firstDay,
    REPLAY.days,
  );

const batchOf = ({ arrivedAt, scans }: Upload): Batch => ({
  scanIds: scans.map(({ scanId }) => scanId),
  parcelIds: scans.map(({ parcelId }) => parcelId),
  kinds: scans.map(({ kind }) => kind),
  scannedAt: scans.map(({ scannedAt }) => scannedAt),
  arrivedAt: scans.map(() => arrivedAt),
});

/**
 * Sends the uploads in order from several connections at once, as fast as the database
 * takes them, and stops every so often to count the parcels that show a state other than
 * that of their newest scan so far.
 */
async function replay(sql: SQL, method: Method, arriving: Upload[]) {
  await sql`TRUNCATE latest, scans_any, scans, parcels`;
  await sql`CREATE TABLE IF NOT EXISTS truth (parcel_id bigint PRIMARY KEY, kind smallint NOT NULL)`;
  const store = METHODS[method];
  const truth = new Map<number, { at: number; kind: number }>();
  const latency = new Histogram();
  const wrong: number[] = [];
  const segment = Math.ceil(arriving.length / REPLAY.checks);
  let storingMs = 0;

  for (let start = 0; start < arriving.length; start += segment) {
    const part = arriving.slice(start, start + segment);
    const began = performance.now();
    let next = 0;
    await Promise.all(
      Array.from({ length: REPLAY.connections }, async () => {
        while (next < part.length) {
          const batch = batchOf(part[next++]!);
          const sent = performance.now();
          await store(sql, batch);
          latency.add(performance.now() - sent);
        }
      }),
    );
    storingMs += performance.now() - began;
    for (const { scans } of part)
      for (const { parcelId, scannedAt, kind } of scans) {
        const known = truth.get(parcelId);
        if (!known || known.at < scannedAt || (known.at === scannedAt && known.kind < kind))
          truth.set(parcelId, { at: scannedAt, kind });
      }
    wrong.push(await wrongStates(sql, method, truth));
  }

  const scansSent = arriving.reduce((total, { scans }) => total + scans.length, 0);
  return {
    scansPerSecond: Math.round(scansSent / (storingMs / 1000)),
    uploadMs: { p50: latency.at(0.5), p99: latency.at(0.99) },
    /** Parcels showing a state that is not their newest scan, at each stop. */
    wrong,
    ...(await stored(sql, method)),
  };
}

async function wrongStates(sql: SQL, method: Method, truth: Map<number, { kind: number }>): Promise<number> {
  await sql`TRUNCATE truth`;
  const ids = [...truth.keys()];
  const kinds = ids.map((id) => truth.get(id)!.kind);
  await sql`INSERT INTO truth SELECT * FROM unnest(${ids}::bigint[], ${kinds}::smallint[])`;
  const [{ wrong }] = await sql.unsafe(`
    SELECT count(*)::int AS wrong FROM truth t
    LEFT JOIN (${SHOWN[method]}) s USING (parcel_id)
    WHERE s.kind IS DISTINCT FROM t.kind`);
  return wrong;
}

/** What the method kept: rows, copies of one scan, and for the ready history, entries it lost or doubled. */
async function stored(sql: SQL, method: Method) {
  if (method === "oneRow") {
    const [row] = await sql`SELECT count(*)::int AS rows, pg_total_relation_size('latest')::bigint AS bytes FROM latest`;
    return { rows: row.rows, megabytes: megabytes(row.bytes) };
  }
  if (method === "everyScan") {
    const [row] = await sql`
      SELECT count(*)::int AS rows,
        (count(*) - count(DISTINCT (parcel_id, kind, scanned_at)))::int AS copies,
        pg_total_relation_size('scans_any')::bigint AS bytes
      FROM scans_any`;
    return { rows: row.rows, copies: row.copies, megabytes: megabytes(row.bytes) };
  }
  const [row] = await sql`
    SELECT (SELECT count(*)::int FROM scans) AS rows,
      pg_total_relation_size('scans')::bigint + pg_total_relation_size('parcels')::bigint AS bytes,
      (SELECT count(*)::int FROM parcels p
        WHERE p.answer IS NOT NULL
          AND jsonb_array_length(p.answer) <> (SELECT count(*) FROM scans s WHERE s.parcel_id = p.parcel_id)
      ) AS "badAnswers"`;
  return {
    rows: row.rows,
    megabytes: megabytes(row.bytes),
    ...(method === "withAnswer" && { badAnswers: row.badAnswers }),
  };
}

const megabytes = (bytes: number | bigint) => Math.round(Number(bytes) / 2 ** 20);
