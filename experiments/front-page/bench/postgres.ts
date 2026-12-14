import { PostgresServer } from "@lab/bench-kit/postgres-server";
import type { SQL } from "bun";
import { readFileSync } from "node:fs";
import { type Popularity, PEOPLE, seedPosts } from "./seed-posts";

const SCHEMA = readFileSync(
  new URL("../src/postgres-schema.sql", import.meta.url),
  "utf8",
);

const CONFIG = {
  max_connections: 200,
  shared_buffers: "4GB",
  // Large enough that no checkpoint is forced in the middle of a probe.
  max_wal_size: "16GB",
};

/** Postgres with a seeded database for each popularity, and a fresh copy for every run. */
export class SeededPostgres {
  private constructor(readonly server: PostgresServer) {}

  static async start(
    directory: string,
    cpus: number[],
  ): Promise<SeededPostgres> {
    return new SeededPostgres(
      await PostgresServer.start({ directory, cpus, config: CONFIG }),
    );
  }

  async seed(popularity: Popularity): Promise<void> {
    await this.server.query("postgres", (sql) =>
      sql.unsafe(`CREATE DATABASE ${popularity}`),
    );
    await this.server.query(popularity, async (sql) => {
      await sql.unsafe(SCHEMA);
      await sql`INSERT INTO people (name) SELECT 'Person ' || n FROM generate_series(1, ${PEOPLE}::int) AS n`;
      await insertPosts(sql, popularity);
      await sql`INSERT INTO likes SELECT posts.id, people.id FROM posts JOIN people ON people.id <= posts.likes`;
      await sql`CREATE EXTENSION pg_prewarm`;
      await sql.unsafe("VACUUM ANALYZE");
    });
  }

  /** A fresh copy of the seeded database, read into memory. Returns its URL. */
  async copy(popularity: Popularity): Promise<string> {
    await this.server.query("postgres", async (sql) => {
      await sql.unsafe("DROP DATABASE IF EXISTS run WITH (FORCE)");
      await sql.unsafe(
        `CREATE DATABASE run TEMPLATE ${popularity} STRATEGY FILE_COPY`,
      );
    });
    await this.server.query(
      "run",
      (sql) =>
        sql`SELECT pg_prewarm(oid) FROM pg_class WHERE relkind IN ('r', 'i')`,
    );
    return this.server.url("run");
  }
}

async function insertPosts(sql: SQL, popularity: Popularity): Promise<void> {
  const posts = [...seedPosts(popularity)];
  for (let i = 0; i < posts.length; i += 1000) {
    const rows = posts
      .slice(i, i + 1000)
      .map(({ authorId, publishedAt, ...post }) => ({
        ...post,
        author_id: authorId,
        published_at: publishedAt,
      }));
    await sql`INSERT INTO posts ${sql(rows)}`;
  }
  await sql`SELECT setval('posts_id_seq', ${posts.length})`;
}
