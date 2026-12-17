/** Four ways to store the scans of one upload. Times are Unix seconds. */
import type { SQL } from "bun";

export interface Batch {
  scanIds: number[];
  parcelIds: number[];
  kinds: number[];
  scannedAt: number[];
  arrivedAt: number[];
}

export const METHODS = {
  /** One row a parcel, which the last scan to arrive overwrites. */
  oneRow: (sql: SQL, b: Batch) => sql`
    INSERT INTO latest (parcel_id, kind, scanned_at)
    SELECT DISTINCT ON (parcel) parcel, kind, to_timestamp(at)
    FROM unnest(${b.parcelIds}::bigint[], ${b.kinds}::smallint[], ${b.scannedAt}::float8[])
      WITH ORDINALITY AS u(parcel, kind, at, n)
    ORDER BY parcel, n DESC
    ON CONFLICT (parcel_id) DO UPDATE SET kind = excluded.kind, scanned_at = excluded.scanned_at`,

  /** Every scan as a row of its own, and no id to tell one sent twice. */
  everyScan: (sql: SQL, b: Batch) => sql`
    INSERT INTO scans_any (parcel_id, kind, scanned_at, arrived_at)
    SELECT parcel, kind, to_timestamp(at), to_timestamp(arrived)
    FROM unnest(${b.parcelIds}::bigint[], ${b.kinds}::smallint[], ${b.scannedAt}::float8[], ${b.arrivedAt}::float8[])
      AS u(parcel, kind, at, arrived)`,

  /**
   * Every scan once by its id. A scan moves the parcel on only when it was made later than
   * the one it shows. Handhelds stamp the minute, so two scans can share a time, and then
   * the later step of the journey wins.
   */
  everyScanOnce: (sql: SQL, b: Batch) => sql`
    WITH fresh AS (
      INSERT INTO scans (scan_id, parcel_id, kind, scanned_at, arrived_at)
      SELECT id, parcel, kind, to_timestamp(at), to_timestamp(arrived)
      FROM unnest(${b.scanIds}::bigint[], ${b.parcelIds}::bigint[], ${b.kinds}::smallint[],
        ${b.scannedAt}::float8[], ${b.arrivedAt}::float8[]) AS u(id, parcel, kind, at, arrived)
      ON CONFLICT (scan_id) DO NOTHING
      RETURNING parcel_id, kind, scanned_at
    )
    INSERT INTO parcels (parcel_id, kind, scanned_at)
    SELECT DISTINCT ON (parcel_id) parcel_id, kind, scanned_at FROM fresh ORDER BY parcel_id, scanned_at DESC, kind DESC
    ON CONFLICT (parcel_id) DO UPDATE SET kind = excluded.kind, scanned_at = excluded.scanned_at
    WHERE (parcels.scanned_at, parcels.kind) < (excluded.scanned_at, excluded.kind)`,

  /**
   * The same, and the history the customer sees kept ready. The new scans join the
   * stored history inside the update, which runs on the locked row, so two uploads
   * for one parcel at once both land in it.
   */
  withAnswer: (sql: SQL, b: Batch) => sql`
    WITH fresh AS (
      INSERT INTO scans (scan_id, parcel_id, kind, scanned_at, arrived_at)
      SELECT id, parcel, kind, to_timestamp(at), to_timestamp(arrived)
      FROM unnest(${b.scanIds}::bigint[], ${b.parcelIds}::bigint[], ${b.kinds}::smallint[],
        ${b.scannedAt}::float8[], ${b.arrivedAt}::float8[]) AS u(id, parcel, kind, at, arrived)
      ON CONFLICT (scan_id) DO NOTHING
      RETURNING parcel_id, kind, scanned_at
    )
    INSERT INTO parcels (parcel_id, kind, scanned_at, answer)
    SELECT parcel_id, (array_agg(kind ORDER BY scanned_at DESC, kind DESC))[1], max(scanned_at),
      jsonb_agg(jsonb_build_object('kind', kind, 'at', extract(epoch FROM scanned_at)) ORDER BY scanned_at, kind)
    FROM fresh GROUP BY parcel_id
    ON CONFLICT (parcel_id) DO UPDATE SET
      kind = CASE WHEN (excluded.scanned_at, excluded.kind) > (parcels.scanned_at, parcels.kind)
        THEN excluded.kind ELSE parcels.kind END,
      scanned_at = greatest(parcels.scanned_at, excluded.scanned_at),
      answer = (
        SELECT jsonb_agg(e ORDER BY (e ->> 'at')::float8, (e ->> 'kind')::int)
        FROM jsonb_array_elements(parcels.answer || excluded.answer) e
      )`,
} satisfies Record<string, (sql: SQL, batch: Batch) => Promise<unknown>>;

export type Method = keyof typeof METHODS;

/** The state each parcel shows under a method. */
export const SHOWN: Record<Method, string> = {
  oneRow: "SELECT parcel_id, kind FROM latest",
  everyScan: "SELECT DISTINCT ON (parcel_id) parcel_id, kind FROM scans_any ORDER BY parcel_id, scanned_at DESC, kind DESC",
  everyScanOnce: "SELECT parcel_id, kind FROM parcels",
  withAnswer: "SELECT parcel_id, kind FROM parcels",
};
