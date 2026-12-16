/**
 * Puts pastes in a new R2 bucket behind a custom domain, reads them through
 * Cloudflare's cache, deletes them, and purges them by URL. It measures what a
 * reader waits for on a cache miss and a hit, and how long a deleted paste stays
 * readable before and after the purge. It removes the bucket and the domain at
 * the end.
 */

import { S3Client } from "bun";
import { createHash } from "node:crypto";
import { newId } from "../src/id";

const env = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`set ${name}`);
  return value;
};
const ACCOUNT = env("CF_ACCOUNT_ID");
const ZONE = env("CF_ZONE_ID");
/** Can create R2 buckets and their domains. */
const TOKEN = env("CF_API_TOKEN");
/** Can purge the zone's cache and edit its cache rules. */
const ZONE_TOKEN = env("CF_ZONE_TOKEN");
const DOMAIN = env("EDGE_DOMAIN");
const PASTES = Number(process.env.EDGE_PASTES ?? 20);
const SITTINGS = Number(process.env.SITTINGS ?? 2);
const BODY_BYTES = 10_240;
const POLL_MS = 100;
const GIVE_UP_MS = 60_000;

const BUCKET = `lab-edge-test-${Date.now()}`;
const API = "https://api.cloudflare.com/client/v4";

async function api(token: string, method: string, path: string, body?: unknown) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await response.text();
  if (!raw && response.ok) return null;
  const reply = JSON.parse(raw) as { success: boolean; errors: unknown; result: any };
  if (!reply.success) throw new Error(`${method} ${path}: ${JSON.stringify(reply.errors)}`);
  return reply.result;
}

/** R2's S3 keys derive from an account token: its id, and the SHA-256 of its value. */
async function s3(): Promise<S3Client> {
  const { id } = await api(TOKEN, "GET", `/accounts/${ACCOUNT}/tokens/verify`);
  return new S3Client({
    accessKeyId: id,
    secretAccessKey: createHash("sha256").update(TOKEN).digest("hex"),
    endpoint: `https://${ACCOUNT}.r2.cloudflarestorage.com`,
    bucket: BUCKET,
  });
}

interface Read {
  ms: number;
  status: number;
  cache: string;
  place: string;
}

async function read(url: string): Promise<Read> {
  const started = performance.now();
  const response = await fetch(url);
  await response.arrayBuffer();
  return {
    ms: performance.now() - started,
    status: response.status,
    cache: response.headers.get("cf-cache-status") ?? "none",
    // A Ray ID ends in the code of the data centre that answered.
    place: response.headers.get("cf-ray")?.split("-")[1] ?? "none",
  };
}

/** Reads until `done` holds, and returns every read on the way. */
async function readUntil(url: string, done: (r: Read) => boolean): Promise<Read[]> {
  const reads: Read[] = [];
  const started = performance.now();
  while (performance.now() - started < GIVE_UP_MS) {
    const r = await read(url);
    reads.push(r);
    if (done(r)) return reads;
    await Bun.sleep(POLL_MS);
  }
  throw new Error(`${url}: gave up after ${reads.length} reads, last ${JSON.stringify(reads.at(-1))}`);
}

function text(bytes: number): string {
  const line = "the quick brown fox jumps over the lazy dog\n";
  return line.repeat(Math.ceil(bytes / line.length)).slice(0, bytes);
}

async function domainActive(): Promise<void> {
  const started = performance.now();
  while (performance.now() - started < 10 * 60_000) {
    const status = await api(TOKEN, "GET", `/accounts/${ACCOUNT}/r2/buckets/${BUCKET}/domains/custom/${DOMAIN}`);
    if (status.status?.ownership === "active" && status.status?.ssl === "active") return;
    await Bun.sleep(5_000);
  }
  throw new Error(`${DOMAIN} did not become active`);
}

/** Bun's S3 client sets no Cache-Control, so the upload goes to a presigned URL, and R2 keeps its headers. */
async function put(bucket: S3Client, key: string): Promise<void> {
  const upload = await fetch(bucket.presign(key, { method: "PUT", expiresIn: 300 }), {
    method: "PUT",
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=31536000" },
    body: text(BODY_BYTES),
  });
  if (!upload.ok) throw new Error(`upload ${key}: ${upload.status} ${await upload.text()}`);
}

async function trial(bucket: S3Client) {
  const key = `p/${newId()}.txt`;
  const url = `https://${DOMAIN}/${key}`;
  await put(bucket, key);
  const first = await read(url);
  const untilHit = await readUntil(url, (r) => r.cache === "HIT");
  const hits = [];
  for (let i = 0; i < 5; i++) hits.push(await read(url));

  await bucket.delete(key);
  const afterDelete = await read(url);

  const purged = performance.now();
  await api(ZONE_TOKEN, "POST", `/zones/${ZONE}/purge_cache`, { files: [url] });
  const purgeCallMs = performance.now() - purged;
  const untilGone = await readUntil(url, (r) => r.status === 404);
  return {
    first,
    readsUntilHit: untilHit.length,
    hits,
    afterDelete,
    purgeCallMs,
    goneAfterPurgeMs: performance.now() - purged,
    readsUntilGone: untilGone.length,
  };
}

const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!;
const round = (n: number) => Number(n.toPrecision(3));

const CACHE_PHASE = `/zones/${ZONE}/rulesets/phases/http_request_cache_settings/entrypoint`;

/**
 * Cloudflare caches only some file types by default, and plain text is not one.
 * This adds one rule that makes every response on the test domain cacheable,
 * and returns how to take it away again.
 */
async function cacheRule(): Promise<() => Promise<void>> {
  const rule = {
    description: `lab edge test ${BUCKET}`,
    expression: `(http.host eq "${DOMAIN}")`,
    action: "set_cache_settings",
    action_parameters: { cache: true },
  };
  const existing = await api(ZONE_TOKEN, "GET", CACHE_PHASE).catch(() => null);
  if (!existing) {
    const created = await api(ZONE_TOKEN, "PUT", CACHE_PHASE, { rules: [rule] });
    return () => api(ZONE_TOKEN, "DELETE", `/zones/${ZONE}/rulesets/${created.id}`);
  }
  const updated = await api(ZONE_TOKEN, "POST", `/zones/${ZONE}/rulesets/${existing.id}/rules`, rule);
  const added = updated.rules.find((r: { description: string }) => r.description === rule.description);
  return () => api(ZONE_TOKEN, "DELETE", `/zones/${ZONE}/rulesets/${existing.id}/rules/${added.id}`);
}

/** Three reads of one paste with no cache rule, to show what the default does. */
async function withoutRule(bucket: S3Client) {
  const key = `p/${newId()}.txt`;
  await put(bucket, key);
  const reads = [];
  for (let i = 0; i < 3; i++) reads.push(await read(`https://${DOMAIN}/${key}`));
  await bucket.delete(key);
  return reads.map((r) => r.cache);
}

await api(TOKEN, "POST", `/accounts/${ACCOUNT}/r2/buckets`, { name: BUCKET });
let removeRule: (() => Promise<void>) | undefined;
try {
  await api(TOKEN, "POST", `/accounts/${ACCOUNT}/r2/buckets/${BUCKET}/domains/custom`, {
    domain: DOMAIN,
    zoneId: ZONE,
    enabled: true,
  });
  await domainActive();
  const bucket = await s3();
  const defaultCache = await withoutRule(bucket);
  removeRule = await cacheRule();
  const probe = `p/${newId()}.txt`;
  await put(bucket, probe);
  await readUntil(`https://${DOMAIN}/${probe}`, (r) => r.cache !== "DYNAMIC");
  await bucket.delete(probe);
  const sittings = [];
  for (let s = 0; s < SITTINGS; s++) sittings.push(await sitting(bucket, s + 1));
  const results = { pastes: PASTES, bodyBytes: BODY_BYTES, withoutRule: defaultCache, sittings };
  console.log(JSON.stringify(results, null, 2));
  await Bun.write(new URL("../edge.json", import.meta.url), `${JSON.stringify(results, null, 2)}\n`);
} finally {
  await removeRule?.().catch(console.error);
  await api(TOKEN, "DELETE", `/accounts/${ACCOUNT}/r2/buckets/${BUCKET}/domains/custom/${DOMAIN}`).catch(console.error);
  const bucket = await s3();
  for (const { key } of (await bucket.list({ prefix: "p/" })).contents ?? []) await bucket.delete(key);
  await api(TOKEN, "DELETE", `/accounts/${ACCOUNT}/r2/buckets/${BUCKET}`).catch(console.error);
}

async function sitting(bucket: S3Client, number: number) {
  const trials = [];
  for (let i = 0; i < PASTES; i++) {
    trials.push(await trial(bucket));
    console.log(`sitting ${number}, paste ${i + 1}: ${JSON.stringify(trials.at(-1))}`);
  }
  return {
    firstRead: { cache: [...new Set(trials.map((t) => t.first.cache))], medianMs: round(median(trials.map((t) => t.first.ms))) },
    hit: { medianMs: round(median(trials.flatMap((t) => t.hits.map((h) => h.ms)))) },
    places: [...new Set(trials.flatMap((t) => [t.first, ...t.hits].map((r) => r.place)))],
    readsUntilHit: { median: median(trials.map((t) => t.readsUntilHit)), most: Math.max(...trials.map((t) => t.readsUntilHit)) },
    servedAfterDelete: trials.filter((t) => t.afterDelete.status === 200).length,
    goneAfterPurgeMs: {
      median: round(median(trials.map((t) => t.goneAfterPurgeMs))),
      most: round(Math.max(...trials.map((t) => t.goneAfterPurgeMs))),
    },
  };
}
