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
    const [snapshot]: { version: number; text: string }[] = await this.sql`
      SELECT version, text FROM snapshots WHERE document_id = ${id}`;
    if (!snapshot) return null;
    const [edit]: { version: number; length: number }[] = await this.sql`
      SELECT version, length FROM edits WHERE document_id = ${id} ORDER BY version DESC LIMIT 1`;
    const snapshotVersion = snapshot.version;
    // Without a newer edit, the old ones may be gone.
    return edit && edit.version >= snapshotVersion
      ? { ...edit, snapshotVersion }
      : {
          version: snapshotVersion,
          length: snapshot.text.length,
          snapshotVersion,
        };
  }

  async read(id: number): Promise<{ version: number; text: string } | null> {
    // One statement reads both, so a snapshot written meanwhile cannot leave a gap.
    const rows: { version: number; text: string | null; change: string }[] =
      await this.sql`
      SELECT version, text, NULL AS change FROM snapshots WHERE document_id = ${id}
      UNION ALL
      SELECT edits.version, NULL, change FROM edits JOIN snapshots USING (document_id)
      WHERE document_id = ${id} AND edits.version > snapshots.version
      ORDER BY version`;
    const [snapshot, ...edits] = rows;
    if (!snapshot) return null;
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
