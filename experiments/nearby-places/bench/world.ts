import { existsSync, mkdirSync } from "node:fs";
import { manifestFile } from "../src/columns";
import { Grid } from "../src/grid";
import { SnapshotWriter } from "../src/snapshot-writer";
import { DuckDb } from "./duckdb";

/** `real` is the places as they are. `grown` adds displaced copies, up to 200 million. */
export type World = "real" | "grown";

const COLUMNS = "id, lat_e7, lng_e7, category_id, name";
/** The share of the places that gets a second copy: 90.3 + 90.3 + 19.4 is 200 million. */
const SECOND_COPY = 0.21494;
const MOVED_M = 600;

/** The places of the world, and the files that the runs need of them. */
export class Places {
  private readonly db: DuckDb;

  private constructor(private readonly directory: string) {
    this.db = new DuckDb(`${directory}/world.duckdb`, `${directory}/sorting`);
  }

  /** Expects the file that `get-places.sh` makes in the directory. */
  static async open(directory: string): Promise<Places> {
    mkdirSync(directory, { recursive: true });
    const isNew = !existsSync(`${directory}/world.duckdb`);
    const places = new Places(directory);
    if (isNew) await places.db.run(loadWorld(`${directory}/places.parquet`));
    return places;
  }

  /** The directory of a snapshot, which is written the first time. */
  async snapshot(world: World, geohashLength: number): Promise<string> {
    const directory = `${this.directory}/${world}-${geohashLength}`;
    if (existsSync(manifestFile(directory))) return directory;
    console.log(`  writing the ${world} snapshot, length ${geohashLength}`);
    const writer = new SnapshotWriter(directory, {
      geohashLength,
      categories: await this.categories(),
      slot: null,
    });
    const query = `SELECT ${COLUMNS} FROM ${world} ORDER BY ${cellOrder(geohashLength)}`;
    for await (const [id, lat, lng, category, name] of this.db.rows(query))
      writer.add({
        id: Number(id),
        latE7: Number(lat),
        lngE7: Number(lng),
        category: Number(category),
        name: name!,
      });
    writer.finish();
    return directory;
  }

  async categories(): Promise<string[]> {
    const rows = this.db.rows("SELECT name FROM categories ORDER BY id");
    return (await Array.fromAsync(rows)).map(([name]) => name!);
  }

  /** The real places and the categories, as files that Postgres can copy. */
  async postgresFiles(): Promise<{ places: string; categories: string }> {
    const files = {
      places: `${this.directory}/places.tsv`,
      categories: `${this.directory}/categories.tsv`,
    };
    if (!existsSync(files.places)) {
      await this.db.save("SELECT id, name FROM categories", files.categories);
      await this.db.save(`SELECT ${COLUMNS} FROM real`, files.places);
    }
    return files;
  }

  /** Places in a repeatable random order. */
  async sample(
    count: number,
  ): Promise<{ lat: number; lng: number; category: string }[]> {
    const rows = this.db.rows(`
      SELECT lat_e7 / 1e7, lng_e7 / 1e7, categories.name
      FROM real JOIN categories ON categories.id = category_id
      ORDER BY hash(real.id) LIMIT ${count}`);
    return (await Array.fromAsync(rows)).map(([lat, lng, category]) => ({
      lat: Number(lat),
      lng: Number(lng),
      category: category!,
    }));
  }
}

export const UNCATEGORIZED = "uncategorized";

const loadWorld = (parquet: string) => `
  CREATE VIEW raw AS
    SELECT
      lat, lng,
      regexp_replace(name, '[\\x00\\t\\r\\n\\\\]', ' ', 'g') AS name,
      coalesce(category, '${UNCATEGORIZED}') AS category
    FROM '${parquet}';
  CREATE TABLE categories AS
    SELECT row_number() OVER (ORDER BY category) - 1 AS id, category AS name
    FROM (SELECT DISTINCT category FROM raw);
  CREATE TABLE real AS
    SELECT
      row_number() OVER ()::INTEGER AS id,
      round(lat * 1e7)::INTEGER AS lat_e7,
      round(lng * 1e7)::INTEGER AS lng_e7,
      categories.id::SMALLINT AS category_id,
      raw.name
    FROM raw JOIN categories ON categories.name = category;
  CREATE VIEW grown AS
    SELECT ${COLUMNS} FROM real
    UNION ALL ${movedCopy(1, 1)}
    UNION ALL ${movedCopy(2, SECOND_COPY)};
`;

/** A copy of a share of the places, each moved up to `MOVED_M` in a direction of its own. */
function movedCopy(number: number, share: number): string {
  const random = (salt: string) => `(hash(id, '${salt}${number}') / 2.0 ** 64)`;
  const metres = `${MOVED_M} * ${random("far")}`;
  const direction = `2 * pi() * ${random("way")}`;
  const e7PerMetre = 1e7 / 111_195;
  return `
    SELECT
      id + ${number} * (SELECT max(id) FROM real) AS id,
      ${within(900000000, `lat_e7 + ${metres} * sin(${direction}) * ${e7PerMetre}`)} AS lat_e7,
      ${within(
        1800000000,
        `lng_e7 + ${metres} * cos(${direction}) * ${e7PerMetre}
          / greatest(cos(radians(lat_e7 / 1e7)), 0.01)`,
      )} AS lng_e7,
      category_id,
      name
    FROM real WHERE ${random("copied")} < ${share}`;
}

const within = (furthest: number, value: string) =>
  `greatest(least(${value}, ${furthest}), ${-furthest})::INTEGER`;

function cellOrder(geohashLength: number): string {
  const { rows, columns } = new Grid(geohashLength);
  return `
    least((lat_e7 + 900000000::BIGINT) * ${rows} // 1800000000, ${rows - 1}),
    least((lng_e7 + 1800000000::BIGINT) * ${columns} // 3600000000, ${columns - 1})`;
}
