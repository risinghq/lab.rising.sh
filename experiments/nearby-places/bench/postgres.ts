import { PostgresServer } from "@lab/bench-kit/postgres-server";
import type { SQL } from "bun";
import { readFileSync } from "node:fs";
import type { Places } from "./world";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

const CONFIG = {
  max_connections: 200,
  // Holds all of PostGIS's table and indexes, so no search waits for the disk.
  shared_buffers: Bun.env.SHARED_BUFFERS ?? "20GB",
  maintenance_work_mem: "1GB",
  // Large enough that no checkpoint is forced in the middle of a probe.
  max_wal_size: "16GB",
  wal_level: "logical",
  jit: "off",
};

/** Postgres with the real places, in databases that are filled when a run first asks. */
export class FilledPostgres {
  private readonly filled = new Map<string, Promise<string>>();

  private constructor(
    readonly server: PostgresServer,
    private readonly places: Places,
  ) {}

  static async start(
    directory: string,
    cpus: number[],
    places: Places,
  ): Promise<FilledPostgres> {
    const server = await PostgresServer.start({
      directory,
      cpus,
      config: CONFIG,
    });
    return new FilledPostgres(server, places);
  }

  /** The URL of the database that the index follows. */
  followed(): Promise<string> {
    return this.fill("followed", async (sql, files) => {
      await sql.unsafe(read("../src/schema.sql"));
      await sql.unsafe(`COPY categories FROM '${files.categories}'`);
      await sql.unsafe(`COPY places FROM '${files.places}'`);
    });
  }

  /** The URL of the database that PostGIS searches. */
  postgis(): Promise<string> {
    return this.fill("postgis", async (sql, files) => {
      await sql.unsafe(read("./postgis-schema.sql"));
      await sql.unsafe(`
        CREATE TABLE categories (id smallint PRIMARY KEY, name text NOT NULL);
        COPY categories FROM '${files.categories}';
        CREATE UNLOGGED TABLE loaded
          (id integer, lat_e7 integer, lng_e7 integer, category_id smallint, name text);
        COPY loaded FROM '${files.places}';
        INSERT INTO spots
          SELECT id, category_id,
            ST_SetSRID(ST_MakePoint(lng_e7 / 1e7, lat_e7 / 1e7), 4326)::geography, name
          FROM loaded;
        DROP TABLE loaded;`);
      const started = performance.now();
      await sql.unsafe(
        "CREATE INDEX spots_position ON spots USING gist (position)",
      );
      const seconds = (performance.now() - started) / 1000;
      console.log(`  PostGIS built its index in ${Math.round(seconds)} s`);
      await sql.unsafe("CREATE EXTENSION pg_prewarm");
    });
  }

  private fill(
    name: string,
    work: (
      sql: SQL,
      files: { places: string; categories: string },
    ) => Promise<void>,
  ): Promise<string> {
    const filling = this.filled.get(name) ?? this.make(name, work);
    this.filled.set(name, filling);
    return filling;
  }

  private async make(
    name: string,
    work: (
      sql: SQL,
      files: { places: string; categories: string },
    ) => Promise<void>,
  ): Promise<string> {
    console.log(`  filling the database ${name}`);
    const files = await this.places.postgresFiles();
    await this.server.query("postgres", (sql) =>
      sql.unsafe(`CREATE DATABASE ${name}`),
    );
    await this.server.query(name, async (sql) => {
      await work(sql, files);
      await sql.unsafe("VACUUM ANALYZE");
      await sql.unsafe("CHECKPOINT");
    });
    return this.server.url(name);
  }
}
