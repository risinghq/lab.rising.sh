import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { seeded } from "@lab/bench-kit/random";
import { cpuTimeUs, family } from "@lab/bench-kit/usage";
import { SQL } from "bun";
import { BloomFilter, FingerprintSet } from "../../src/seen";
import { heapBytes, type Lab, round } from "../lab";
import {
  BATCH,
  BITS_PER_KEY,
  CRAWLS,
  KEYS,
  NEWEST,
  ROWS,
  SECONDS,
} from "../settings";

const LOOKUPS = 1_000_000;
const CONNECTIONS = 32;

/** What remembering every address costs: memory, wrong answers and time, three ways. */
export async function seen(lab: Lab) {
  const { urls, real } = await realAddresses(lab);
  return {
    real,
    bloom: fullBloom(urls),
    fingerprints: fullFingerprints(urls),
    postgres: await inPostgres(lab, urls),
  };
}

/**
 * The newest crawl's addresses in a JavaScript Set and in a Bloom filter sized for them. The
 * older crawl's addresses that the newer one lacks show how often the filter wrongly says seen.
 */
async function realAddresses(lab: Lab) {
  const before = heapBytes();
  const set = new Set<string>();
  let characters = 0;
  for await (const page of lab.pages(NEWEST)) {
    if (set.has(page.url)) continue;
    set.add(page.url);
    characters += page.url.length;
  }
  const setBytes = heapBytes() - before;
  const bloom = new BloomFilter(set.size, BITS_PER_KEY);
  for (const url of set) bloom.addNew(url);
  let absent = 0;
  let wronglySeen = 0;
  for await (const page of lab.pages(CRAWLS[0])) {
    if (set.has(page.url)) continue;
    absent++;
    if (bloom.has(page.url)) wronglySeen++;
  }
  return {
    urls: [...set],
    real: {
      addresses: set.size,
      meanLength: round(characters / set.size, 1),
      setBytesPerAddress: round(setBytes / set.size),
      bloomBytesPerAddress: round(bloom.bytes / set.size, 2),
      bloomHashes: bloom.hashes,
      absentAsked: absent,
      wronglySeen: round(wronglySeen / absent, 4),
    },
  };
}

/** Nanoseconds for each of `count` calls of `ask`, over the real addresses in turn. */
function timeEach(
  urls: string[],
  count: number,
  ask: (url: string) => boolean,
) {
  let yes = 0;
  const started = performance.now();
  for (let i = 0; i < count; i++) if (ask(urls[i % urls.length]!)) yes++;
  return {
    ns: round(((performance.now() - started) * 1e6) / count),
    yes: round(yes / count, 4),
  };
}

/**
 * A filter sized for `KEYS` addresses. A filter holding n of the m/k keys it was sized for has
 * about half its bits set; random bits at that density stand in for the billion inserts.
 */
function fullBloom(urls: string[]) {
  const bloom = new BloomFilter(KEYS, BITS_PER_KEY);
  const words = new Uint32Array(
    bloom.bits.buffer,
    0,
    Math.floor(bloom.bits.byteLength / 4),
  );
  const random = seeded(11);
  const started = performance.now();
  for (let i = 0; i < words.length; i++) words[i] = random() * 2 ** 32;
  const fillSeconds = (performance.now() - started) / 1000;
  const lookup = timeEach(urls, LOOKUPS, (url) => bloom.has(url));
  const add = timeEach(urls, LOOKUPS, (url) => bloom.addNew(url));
  return {
    keys: KEYS,
    bytes: bloom.bytes,
    fillSeconds: round(fillSeconds, 1),
    lookupNs: lookup.ns,
    /** None of these addresses was put in, so every yes is a wrong one. */
    wronglySeen: lookup.yes,
    addNs: add.ns,
  };
}

/** A fingerprint table sized for `KEYS`, filled with `KEYS` random fingerprints. */
function fullFingerprints(urls: string[]) {
  const table = new FingerprintSet(KEYS);
  const random = seeded(13);
  const started = performance.now();
  for (let i = 0; i < KEYS; i++)
    table.addPrint((random() * 2 ** 32) >>> 0, (random() * 2 ** 32) >>> 0);
  const fillSeconds = (performance.now() - started) / 1000;
  const add = timeEach(urls, LOOKUPS, (url) => table.addNew(url));
  return {
    keys: KEYS,
    bytes: table.bytes,
    fillSeconds: round(fillSeconds, 1),
    fillNs: round((fillSeconds * 1e9) / KEYS),
    addNs: add.ns,
    /** Real addresses that were already in the table: should be about none. */
    wronglySeen: round(1 - add.yes, 6),
  };
}

const fingerprint = (url: string) =>
  BigInt.asIntN(64, Bun.hash.wyhash(url, 0n)).toString();

/**
 * Fingerprints as rows of a Postgres table with a primary key. Each statement offers a batch of
 * links and gets back the new ones, as a crawler that keeps the set in a database would.
 */
async function inPostgres(lab: Lab, urls: string[]) {
  const postgres = await PostgresServer.start({
    directory: `${lab.directory}/postgres`,
    cpus: lab.cpus.postgres,
    config: {
      shared_buffers: Bun.env.SHARED_BUFFERS ?? "8GB",
      maintenance_work_mem: "2GB",
      max_wal_size: "32GB",
      max_connections: 100,
      synchronous_commit: "off",
    },
  });
  Bun.spawnSync([
    "taskset",
    "-acp",
    [...lab.cpus.app, ...lab.cpus.load].join(","),
    String(process.pid),
  ]);
  await postgres.query("postgres", (sql) => sql.unsafe("CREATE DATABASE lab"));
  const sql = new SQL(postgres.url("lab"), { max: CONNECTIONS });
  try {
    await sql.unsafe("CREATE TABLE prints (print bigint PRIMARY KEY)");
    const started = performance.now();
    const step = 10_000_000;
    for (let at = 0; at < ROWS; at += step) {
      await sql.unsafe(`
        INSERT INTO prints SELECT (random() * 1.8e19 - 9.2e18)::bigint
        FROM generate_series(1, ${Math.min(step, ROWS - at)}) ON CONFLICT DO NOTHING`);
    }
    const loadSeconds = (performance.now() - started) / 1000;
    await sql.unsafe("VACUUM ANALYZE prints");
    const [size] = await sql`
      SELECT count(*)::bigint AS rows, pg_relation_size('prints')::bigint AS "tableBytes",
        pg_relation_size('prints_pkey')::bigint AS "indexBytes" FROM prints`;
    const before = cpuTimeUs(family(postgres.pid));
    const end = performance.now() + SECONDS * 1000;
    let next = 0;
    let batches = 0;
    let fresh = 0;
    await Promise.all(
      Array.from({ length: CONNECTIONS }, async () => {
        while (performance.now() < end) {
          const batch = Array.from({ length: BATCH }, () =>
            fingerprint(urls[next++ % urls.length]!),
          );
          const rows = await sql`
            INSERT INTO prints SELECT unnest(${`{${batch.join(",")}}`}::bigint[])
            ON CONFLICT DO NOTHING RETURNING print`;
          fresh += rows.length;
          batches++;
        }
      }),
    );
    const cores = (cpuTimeUs(family(postgres.pid)) - before) / (SECONDS * 1e6);
    return {
      rows: Number(size.rows),
      loadSeconds: round(loadSeconds, 1),
      tableBytes: Number(size.tableBytes),
      indexBytes: Number(size.indexBytes),
      connections: CONNECTIONS,
      batch: BATCH,
      postgresCpus: lab.cpus.postgres.length,
      linksPerSecond: Math.round((batches * BATCH) / SECONDS),
      newShare: round(fresh / (batches * BATCH), 3),
      postgresCores: round(cores, 2),
    };
  } finally {
    await sql.close();
    await postgres.stop();
  }
}
