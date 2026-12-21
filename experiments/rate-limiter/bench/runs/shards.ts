import { physicalCores } from "@lab/bench-kit/machine";
import { RedisServer } from "@lab/bench-kit/redis-server";
import { fleetPace } from "../fleet-pace";
import type { Lab } from "../lab";

const EACH = Number(Bun.env.EACH ?? 25_000);
const COUNTS = [1, 2, 3, 4];
const FIRST_PORT = 16400;

/**
 * The same traffic for each Redis, with more of them. Then downloads, which two
 * limits cover, on one. The last row has no Redis: its waits are the bench's own.
 */
export async function shards(lab: Lab) {
  const cores = physicalCores().filter(([cpu]) => lab.cpus.postgres.includes(cpu!));
  const counts = COUNTS.filter((count) => count <= cores.length);
  const rows = [];
  for (const { count, downloads } of [
    ...counts.map((count) => ({ count, downloads: false })),
    { count: 1, downloads: true },
    { count: 0, downloads: false },
  ]) {
    const rate = (count || counts.length) * EACH;
    const servers = await Promise.all(
      cores.slice(0, count).map((core, i) => RedisServer.start(`${lab.directory}-${i}`, core, FIRST_PORT + i)),
    );
    try {
      const row = { shards: count, downloads, ...(await fleetPace(servers, lab.gatewayCpus, rate, downloads)) };
      console.log(`  ${JSON.stringify(row)}`);
      rows.push(row);
    } finally {
      await Promise.all(servers.map((server) => server.stop()));
    }
  }
  return rows;
}
