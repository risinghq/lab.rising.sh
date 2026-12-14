import { flushRedis } from "../containers";
import { Fleet } from "../fleet";
import { load } from "../load";
import { hitRate, seeded, zipf } from "../popularity";
import { open } from "../requests";

const DAY = 86_400;
const LINKS = 1_000_000_000;
const OPENS_PER_DAY = 100_000_000;

/** Compares the model with the running service, on a lifetime short enough to watch. */
async function checked(codes: string[]) {
  const [perSecond, ttlSeconds] = [5000, 10];
  await flushRedis();
  const fleet = await Fleet.start({ connections: 10, servers: 8, sharedTtl: () => ttlSeconds * 1000 });
  const pick = zipf(codes.length, seeded(6));
  const result = await load({
    perSecond,
    seconds: ttlSeconds * 4,
    counts: fleet.counts,
    send: (n) => open(fleet.servers, codes[pick()]!, n),
  });
  await fleet.stop();
  const settled = result.seconds.postgresReads.slice(ttlSeconds * 2);
  const reads = settled.reduce((sum, second) => sum + second, 0);
  return {
    links: codes.length,
    perSecond,
    ttlSeconds,
    statuses: result.statuses,
    measured: 1 - reads / (settled.length * perSecond),
    model: hitRate(codes.length, perSecond, ttlSeconds).hitRate,
  };
}

/** What the model says about the full problem, by how long Redis keeps a link. */
function atFullScale() {
  const perSecond = OPENS_PER_DAY / DAY;
  return [1 / 24, 1, 7, 30].map((days) => {
    const { hitRate: rate, entries } = hitRate(LINKS, perSecond, days * DAY);
    return { days, hitRate: rate, entries, postgresReadsPerSecond: perSecond * (1 - rate) };
  });
}

export async function hitRates(codes: string[]) {
  return { checked: await checked(codes), atFullScale: atFullScale() };
}
