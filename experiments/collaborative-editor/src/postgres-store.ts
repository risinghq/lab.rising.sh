import type { SQL } from "bun";
import { apply, composeAll } from "./change";
import type {
  DocumentStore,
  Edit,
  EditRange,
  Latest,
  LoggedEdit,
} from "./store";

const KEPT_DAYS = 30;
const DUPLICATE_KEY = "23505";

/** An error, so that people try again and find the new place. */
function refuseMoved(id: number, place: string | null) {
  if (place !== null) throw new Error(`document ${id} moved to ${place}`);
}

export class PostgresStore implements DocumentStore {
  constructor(private readonly sql: SQL) {}

  async create(text: string): Promise<number> {
    const [{ id }] = await this.sql`
      WITH made AS (INSERT INTO documents DEFAULT VALUES RETURNING id)
      INSERT INTO snapshots (document_id, version, text) SELECT id, 0, ${text} FROM made
      RETURNING document_id::int AS id`;
    return id;
  }

  async latest(id: number): Promise<Latest | null> {
    // One statement reads both, so a move cannot close the log between them.
    const [row]: {
      snapshotVersion: number;
      text: string;
      movedTo: string | null;
      version: number | null;
      length: number;
    }[] = await this.sql`
      SELECT snapshots.version AS "snapshotVersion", text,
        moved_to AS "movedTo", newest.version, newest.length
      FROM snapshots LEFT JOIN LATERAL (
        SELECT version, length FROM edits WHERE document_id = ${id}
        ORDER BY version DESC LIMIT 1) newest ON true
      WHERE document_id = ${id}`;
    if (!row) return null;
    refuseMoved(id, row.movedTo);
    const { snapshotVersion, text, version, length } = row;
    // Without a newer edit, the old ones may be gone.
    return version !== null && version >= snapshotVersion
      ? { version, length, snapshotVersion }
      : { version: snapshotVersion, length: text.length, snapshotVersion };
  }

  async read(id: number): Promise<{ version: number; text: string } | null> {
    // One statement reads both, so a snapshot written meanwhile cannot leave a gap.
    const rows: {
      version: number;
      text: string | null;
      movedTo: string | null;
      change: string;
    }[] = await this.sql`
      SELECT version, text, moved_to AS "movedTo", NULL AS change
      FROM snapshots WHERE document_id = ${id}
      UNION ALL
      SELECT edits.version, NULL, NULL, change FROM edits JOIN snapshots USING (document_id)
      WHERE document_id = ${id} AND edits.version > snapshots.version
      ORDER BY version`;
    const [snapshot, ...edits] = rows;
    if (!snapshot) return null;
    refuseMoved(id, snapshot.movedTo);
    return {
      version: rows.at(-1)!.version,
      text: apply(
        snapshot.text!,
        composeAll(edits.map(({ change }) => JSON.parse(change))),
      ),
    };
  }

  async edits(
    id: number,
    { after, through, limit }: EditRange,
  ): Promise<LoggedEdit[]> {
    const rows: { version: number; session: string; change: string }[] =
      await this.sql`
      SELECT version, session, change FROM edits
      WHERE document_id = ${id} AND version > ${after} AND version <= ${through}
      ORDER BY version LIMIT ${limit}`;
    return rows.map((row) => ({ ...row, change: JSON.parse(row.change) }));
  }

  async append(edits: Edit[]): Promise<boolean> {
    const column = <Key extends keyof Edit>(key: Key, type: string) =>
      this.sql.array(
        edits.map((edit) => edit[key]),
        type as "INTEGER",
      );
    const changes = this.sql.array(
      edits.map(({ change }) => JSON.stringify(change)),
      "TEXT",
    );
    try {
      await this.sql`
        INSERT INTO edits (document_id, version, session, change, length)
        SELECT * FROM unnest(
          ${column("documentId", "BIGINT")}, ${column("version", "INTEGER")},
          ${column("session", "UUID")}, ${changes}, ${column("length", "INTEGER")})`;
      return true;
    } catch (error) {
      if ((error as { errno?: string }).errno === DUPLICATE_KEY) return false;
      throw error;
    }
  }

  async saveSnapshot(id: number): Promise<void> {
    const document = await this.read(id);
    if (!document) return;
    await this.sql`
      UPDATE snapshots SET version = ${document.version}, text = ${document.text}
      WHERE document_id = ${id} AND version < ${document.version}`;
    // The oldest few thousand are enough, because a snapshot comes every thousand edits.
    await this.sql`
      DELETE FROM edits WHERE document_id = ${id}
        AND stored_at < now() - make_interval(days => ${KEPT_DAYS})
        AND version <= ${document.version}
        AND version < (SELECT min(version) + 5000 FROM edits WHERE document_id = ${id})`;
  }
}
