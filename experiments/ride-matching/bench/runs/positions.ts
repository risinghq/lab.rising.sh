import { cpuTimeUs, family } from "@lab/bench-kit/usage";
import { Positions } from "../../src/positions";
import { Fleet } from "../fleet";
import { DRIVERS, MAP, type Lab } from "../lab";

/** A server that holds the apps' connections sends on this many positions together. */
const TOGETHER = 500;
const SECONDS = 10;
const SEARCHES = 20_000;

/** What it costs to keep 300,000 positions fresh, and to read the nearest 20, in three places. */
export async function positions(lab: Lab) {
  await lab.clear();
  const fleet = new Fleet();
  return {
    memory: inMemory(fleet),
    redis: await inRedis(lab, fleet),
    postgres: await inPostgres(lab, fleet),
  };
}

function inMemory(fleet: Fleet) {
  const index = new Positions(MAP);
  const now = Date.now();
  for (let driver = 0; driver < DRIVERS; driver++) index.put(driver, fleet.x[driver]!, fleet.y[driver]!, true, now);
  // The moves are made before the clock starts. Each round has another place for every driver.
  const places = moves(fleet, 10);
  let puts = 0;
  const from = performance.now();
  while (performance.now() - from < 3000) {
    const { x, y } = places[(puts / DRIVERS) % places.length]!;
    for (let driver = 0; driver < DRIVERS; driver++) index.put(driver, x[driver]!, y[driver]!, true, now);
    puts += DRIVERS;
  }
  const usPerPut = ((performance.now() - from) * 1000) / puts;
  const riders = Array.from({ length: SEARCHES }, () => fleet.somewhere());
  const searchFrom = performance.now();
  for (const rider of riders) index.nearest(rider, 20, now);
  const usPerSearch = ((performance.now() - searchFrom) * 1000) / SEARCHES;
  const arrays = Object.values(index).filter(ArrayBuffer.isView);
  const bytesADriver = Math.round(arrays.reduce((bytes, array) => bytes + array.byteLength, 0) / DRIVERS);
  return { perSecond: Math.round(1e6 / usPerPut), usPerPut, usPerSearch, bytesADriver };
}

async function inRedis({ redis }: Lab, fleet: Fleet) {
  const { client } = redis;
  const used = async () => Number(/used_memory:(\d+)/.exec(await client.send("INFO", ["memory"]))![1]);
  const before = await used();
  // Redis wants degrees. A hundredth of a degree is about a kilometre near the equator.
  const add = (drivers: number[]) =>
    client.send("GEOADD", ["drivers", ...drivers.flatMap((d) => [degrees(fleet.x[d]!), degrees(fleet.y[d]!), String(d)])]);
  for (const part of parts()) await add(part);
  const bytesADriver = Math.round(((await used()) - before) / DRIVERS);
  const write = await busy([redis.pid], 4, async (part) => {
    for (const driver of part) fleet.move(driver);
    await add(part);
  });

  let searches = 0;
  const cpuBefore = cpuTimeUs([redis.pid]);
  await Promise.all(
    Array.from({ length: 16 }, async () => {
      while (searches++ < SEARCHES) {
        const { x, y } = fleet.somewhere();
        await client.send("GEOSEARCH", ["drivers", "FROMLONLAT", degrees(x), degrees(y), "BYRADIUS", "2", "km", "ASC", "COUNT", "20"]);
      }
    }),
  );
  return { ...write, bytesADriver, cpuUsPerSearch: Math.round((cpuTimeUs([redis.pid]) - cpuBefore) / SEARCHES) };
}

async function inPostgres({ sql, postgres }: Lab, fleet: Fleet) {
  await sql`DROP TABLE IF EXISTS positions`;
  await sql`CREATE TABLE positions (driver integer PRIMARY KEY, cell integer, x real, y real, sent_at timestamptz) WITH (fillfactor = 50)`;
  await sql`CREATE INDEX ON positions (cell)`;
  const write = (part: number[]) => {
    const rows = part.map((driver) => ({ driver, cell: cell(fleet, driver), x: fleet.x[driver]!, y: fleet.y[driver]! }));
    return sql`
      INSERT INTO positions SELECT driver, cell, x, y, now()
      FROM json_to_recordset(${JSON.stringify(rows)}::text::json) AS new (driver int, cell int, x real, y real)
      ON CONFLICT (driver) DO UPDATE SET cell = excluded.cell, x = excluded.x, y = excluded.y, sent_at = excluded.sent_at`;
  };
  for (const part of parts()) await write(part);
  await sql.unsafe("VACUUM ANALYZE positions");
  const log = async () => Number((await sql`SELECT pg_current_wal_lsn() - '0/0'::pg_lsn AS bytes`)[0].bytes);
  const logBefore = await log();
  const result = await busy(family(postgres.pid), 8, async (part) => {
    for (const driver of part) fleet.move(driver);
    await write(part);
  });
  const logBytes = (await log()) - logBefore;
  await sql`DROP TABLE positions`;
  return { ...result, logBytesAPosition: Math.round(logBytes / result.positions) };
}

/** Writes as fast as it goes, with this many writers. Each writer has drivers of its own. */
async function busy(pids: number[], writers: number, write: (part: number[]) => Promise<unknown>) {
  const all = parts();
  let positions = 0;
  const cpuBefore = cpuTimeUs(pids);
  const from = performance.now();
  await Promise.all(
    Array.from({ length: writers }, async (_, writer) => {
      for (let next = writer; performance.now() - from < SECONDS * 1000; next += writers) {
        const part = all[next % (all.length - (all.length % writers))]!;
        await write(part);
        positions += part.length;
      }
    }),
  );
  const seconds = (performance.now() - from) / 1000;
  return { positions, perSecond: Math.round(positions / seconds), cpuUsPerPut: (cpuTimeUs(pids) - cpuBefore) / positions };
}

/** All drivers, in the parts in which the servers send them on. */
function parts(): number[][] {
  return Array.from({ length: Math.ceil(DRIVERS / TOGETHER) }, (_, part) =>
    Array.from({ length: Math.min(TOGETHER, DRIVERS - part * TOGETHER) }, (_, n) => part * TOGETHER + n),
  );
}

function moves(fleet: Fleet, rounds: number) {
  return Array.from({ length: rounds }, () => {
    for (let driver = 0; driver < DRIVERS; driver++) fleet.move(driver);
    return { x: fleet.x.slice(), y: fleet.y.slice() };
  });
}

const degrees = (metres: number) => (metres / 111_320).toFixed(6);

const cell = ({ x, y }: Fleet, driver: number) =>
  Math.floor(y[driver]! / MAP.cellMetres) * (MAP.sideMetres / MAP.cellMetres) + Math.floor(x[driver]! / MAP.cellMetres);
