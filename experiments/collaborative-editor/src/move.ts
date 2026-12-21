import type { SQL } from "bun";

const ROWS_AT_ONCE = 5_000;
const DUPLICATE_KEY = "23505";

export interface Move {
  documentId: number;
  /** The log that has the document now. */
  from: SQL;
  /** The log near its writers. */
  to: SQL;
  /** The name of the new place, for whoever still asks the old one. */
  place: string;
}

type Row = { version: number; session: string; change: string; length: number };

/**
 * Moves a document to a log in another region while people type in it. Most of
 * it is copied first. Then the old log takes one last edit, so it refuses the
 * old server from there on, and only the edits since the copy are left. The new
 * log opens the document when it has everything. A move that broke off can run
 * again, but only one move of a document may run at a time.
 */
export async function move(move: Move): Promise<{ closedMs: number }> {
  if (await arrived(move)) return { closedMs: 0 };
  const copied = await copyEdits(move, await firstMissing(move));
  const started = performance.now();
  const last = await closeOldLog(move);
  await copyEdits(move, copied, last);
  await openNewLog(move, last);
  return { closedMs: Math.round(performance.now() - started) };
}

async function arrived({ documentId, to }: Move): Promise<boolean> {
  const here = await to`
    SELECT FROM snapshots WHERE document_id = ${documentId} AND moved_to IS NULL`;
  return here.length > 0;
}

/** A document that comes back has its old edits here, and the last one only closed the log. */
async function firstMissing({ documentId, to }: Move): Promise<number> {
  const [{ newest }] = await to`
    SELECT coalesce(max(version), 1) AS newest FROM edits WHERE document_id = ${documentId}`;
  return newest;
}

const NEWEST = 2 ** 31 - 1;

/** Copies the edits from one version on, and returns the version it would copy next. */
async function copyEdits(
  { documentId, from, to }: Move,
  first: number,
  last = NEWEST,
) {
  let next = first;
  let rows: Row[];
  do {
    rows = await from`
      SELECT version, session, change, length FROM edits
      WHERE document_id = ${documentId} AND version BETWEEN ${next} AND ${last}
      ORDER BY version LIMIT ${ROWS_AT_ONCE}`;
    if (!rows.length) break;
    const column = (key: keyof Row, type: string) =>
      to.array(
        rows.map((row) => row[key]),
        type as "INTEGER",
      );
    await to`
      INSERT INTO edits (document_id, version, session, change, length)
      SELECT ${documentId}::bigint, * FROM unnest(
        ${column("version", "INTEGER")}, ${column("session", "UUID")},
        ${column("change", "TEXT")}, ${column("length", "INTEGER")})
      ON CONFLICT (document_id, version) DO UPDATE
        SET session = excluded.session, change = excluded.change, length = excluded.length`;
    next = rows.at(-1)!.version + 1;
  } while (rows.length === ROWS_AT_ONCE);
  return next;
}

/** Returns the last version that people wrote. */
async function closeOldLog(move: Move): Promise<number> {
  const { documentId, from, place } = move;
  try {
    // The key of this edit is the one the old server needs next, so only one of them gets it.
    await from`
      WITH closed AS (
        UPDATE snapshots SET moved_to = ${place}
        WHERE document_id = ${documentId} AND moved_to IS NULL
        RETURNING document_id, version)
      INSERT INTO edits (document_id, version, session, change, length)
      SELECT document_id, 1 + greatest(version, (
          SELECT max(version) FROM edits WHERE document_id = ${documentId})),
        gen_random_uuid(), '[]', 0
      FROM closed`;
  } catch (error) {
    if ((error as { errno?: string }).errno === DUPLICATE_KEY)
      return closeOldLog(move);
    throw error;
  }
  const [{ last }] = await from`
    SELECT max(version) - 1 AS last FROM edits WHERE document_id = ${documentId}`;
  return last;
}

async function openNewLog({ documentId, from, to }: Move, last: number) {
  const [{ version, text }] = await from`
    SELECT version, text FROM snapshots WHERE document_id = ${documentId}`;
  await to.begin(async (sql) => {
    await sql`
      INSERT INTO documents (id) OVERRIDING SYSTEM VALUE VALUES (${documentId})
      ON CONFLICT DO NOTHING`;
    const opened = await sql`
      INSERT INTO snapshots (document_id, version, text) VALUES (${documentId}, ${version}, ${text})
      ON CONFLICT (document_id) DO UPDATE
        SET version = excluded.version, text = excluded.text, moved_to = NULL
        WHERE snapshots.moved_to IS NOT NULL
      RETURNING document_id`;
    // An open document has newer edits of its own, which must stay.
    if (opened.length)
      await sql`DELETE FROM edits WHERE document_id = ${documentId} AND version > ${last}`;
  });
}
