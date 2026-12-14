import type { SQL } from "bun";
import { BLOCK_SIZE } from "./codes";
import type { Link, NewLink } from "./link";

/** The database that owns every link. */
export interface LinkStore {
  /** Returns false when the code is taken. */
  insert(link: NewLink): Promise<boolean>;
  find(code: string): Promise<Link | null>;
  leaseBlock(): Promise<number>;
}

export async function createSchema(sql: SQL): Promise<void> {
  await sql`
    CREATE TABLE links (
      code text COLLATE "C" PRIMARY KEY,
      long_url text NOT NULL,
      creator_id text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      expires_at timestamptz
    )`;
  await sql.unsafe(`CREATE SEQUENCE link_blocks INCREMENT BY ${BLOCK_SIZE} START WITH 1`);
}

export class PostgresLinks implements LinkStore {
  constructor(private readonly sql: SQL) {}

  async insert(link: NewLink): Promise<boolean> {
    const expiresAt = link.expiresAt === null ? null : new Date(link.expiresAt);
    const rows = await this.sql`
      INSERT INTO links (code, long_url, creator_id, expires_at)
      VALUES (${link.code}, ${link.url}, ${link.creatorId}, ${expiresAt})
      ON CONFLICT (code) DO NOTHING
      RETURNING code`;
    return rows.length === 1;
  }

  async find(code: string): Promise<Link | null> {
    const [row] = await this.sql`SELECT long_url, expires_at FROM links WHERE code = ${code}`;
    return row ? { url: row.long_url, expiresAt: row.expires_at?.getTime() ?? null } : null;
  }

  async leaseBlock(): Promise<number> {
    const [row] = await this.sql`SELECT nextval('link_blocks') AS start`;
    return Number(row.start);
  }
}
