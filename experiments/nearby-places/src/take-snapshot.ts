import { SQL } from "bun";
import { readAllPlaces, readCategories } from "./places-table";
import { SnapshotWriter } from "./snapshot-writer";

export interface SnapshotOptions {
  database: string;
  directory: string;
  geohashLength: number;
  /** A new slot, which keeps the changes from now on for the machines that load this snapshot. */
  slot: string;
}

/** Copies every place into a snapshot. Takes minutes, and edits go on meanwhile. */
export async function takeSnapshot({
  database,
  directory,
  geohashLength,
  slot,
}: SnapshotOptions): Promise<void> {
  const sql = new SQL(database, { max: 1, idleTimeout: 0 });
  try {
    // The slot comes first. An edit between the two is in both, and that is harmless.
    await sql`SELECT pg_create_logical_replication_slot(${slot}, 'pgoutput')`;
    const categories = await readCategories(sql);
    const writer = new SnapshotWriter(directory, {
      geohashLength,
      categories,
      slot,
    });
    for await (const place of readAllPlaces(sql, geohashLength))
      writer.add(place);
    writer.finish();
  } finally {
    await sql.close();
  }
}
