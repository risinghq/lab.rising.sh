import type { SQL } from "bun";

export type Answer = { status: 200; body: string } | { status: 404 | 410 };

interface Row {
  body: string;
  ended: boolean | null;
}

/**
 * A paste as its reader gets it. The date is checked here, so an expired paste
 * is gone at once, whenever the job that deletes rows last ran.
 */
export async function readPaste(sql: SQL, id: string): Promise<Answer> {
  const rows = await sql`SELECT body, expires <= now() AS ended FROM pastes WHERE id = ${id}`;
  return answer(rows as Row[]);
}

/** The same, on a service that numbers its pastes 1, 2, 3. */
export async function readNumbered(sql: SQL, n: number): Promise<Answer> {
  const rows = await sql`SELECT body, expires <= now() AS ended FROM pastes WHERE n = ${n}`;
  return answer(rows as Row[]);
}

function answer([row]: Row[]): Answer {
  if (!row) return { status: 404 };
  if (row.ended) return { status: 410 };
  return { status: 200, body: row.body };
}
