/** One scan service process. Several share the port. */
import { SQL } from "bun";

const settings = JSON.parse(Bun.env.SETTINGS!) as {
  port: number;
  database: string;
  connections: number;
  telling: "inline" | "outbox" | "none";
  push: string;
  timeoutMs: number;
};
const sql = new SQL(settings.database, { max: settings.connections });

interface ScanBody {
  scanId: number;
  parcelId: number;
  kind: number;
  /** Unix milliseconds. */
  scannedAt: number;
}

const insertScan = (db: SQL, scan: ScanBody) => db`
  INSERT INTO scans (scan_id, parcel_id, kind, scanned_at, arrived_at)
  VALUES (${scan.scanId}, ${scan.parcelId}, ${scan.kind}, to_timestamp(${scan.scannedAt / 1000}), now())
  ON CONFLICT (scan_id) DO NOTHING`;

/** Asks the push service to tell the customer. A failure is not retried. */
async function pushNow(scan: ScanBody): Promise<void> {
  try {
    await fetch(settings.push, {
      method: "POST",
      body: JSON.stringify({ parcelId: scan.parcelId, scannedMs: scan.scannedAt }),
      signal: AbortSignal.timeout(settings.timeoutMs),
    });
  } catch {}
}

const STORE: Record<typeof settings.telling, (scan: ScanBody) => Promise<unknown>> = {
  none: (scan) => insertScan(sql, scan),
  inline: async (scan) => {
    await insertScan(sql, scan);
    await pushNow(scan);
  },
  outbox: (scan) =>
    sql.begin(async (tx) => {
      await insertScan(tx, scan);
      await tx`INSERT INTO outbox (parcel_id, scanned_ms) VALUES (${scan.parcelId}, ${scan.scannedAt})`;
    }),
};
const store = STORE[settings.telling];

Bun.serve({
  port: settings.port,
  reusePort: true,
  routes: {
    "/history/:id": async (request) => {
      const rows = await sql`
        SELECT kind, extract(epoch FROM scanned_at)::float8 AS at
        FROM read_scans WHERE parcel_id = ${Number(request.params.id)} ORDER BY scanned_at`;
      return rows.length ? Response.json(rows) : new Response(null, { status: 404 });
    },
    "/answer/:id": async (request) => {
      const [row] = await sql`SELECT answer FROM read_parcels WHERE parcel_id = ${Number(request.params.id)}`;
      return row
        ? new Response(row.answer, { headers: { "content-type": "application/json" } })
        : new Response(null, { status: 404 });
    },
    "/scans": {
      POST: async (request) => {
        await store((await request.json()) as ScanBody);
        return new Response(null, { status: 204 });
      },
    },
  },
});
process.send!("listening");
