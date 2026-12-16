import { SQL } from "bun";
import { pageAtOnce, pageOneByOne } from "../../src/shop";
import type { Lab } from "../lab";
import { DISTANCE, ROUND_TRIP_MS } from "../settings";
import { summary, timeEach } from "../timing";

const AT_ONCE = 8;

/** A shopper in Tokyo opens product pages while the shop's database is in Virginia. */
export async function distance(lab: Lab) {
  const product = (i: number) => 1 + ((i * 7919) % DISTANCE.products);
  const overLink = new SQL(lab.virginiaUrl("tokyo"), { max: AT_ONCE });
  const nearby = new SQL(lab.copyUrl("tokyo"), { max: AT_ONCE });
  try {
    await warm(overLink);
    await warm(nearby);
    const cases = [
      {
        how: "six reads, one after another, over open connections",
        latency: await timeEach(DISTANCE.pages, AT_ONCE, (i) => pageOneByOne(overLink, product(i)).then(() => {})),
      },
      {
        how: "six reads on a new connection for each page",
        latency: await timeEach(DISTANCE.pages, AT_ONCE, async (i) => {
          const fresh = new SQL(lab.virginiaUrl("tokyo"), { max: 1 });
          await pageOneByOne(fresh, product(i));
          await fresh.close();
        }),
      },
      {
        how: "one statement for the whole page",
        latency: await timeEach(DISTANCE.pages, AT_ONCE, (i) => pageAtOnce(overLink, product(i)).then(() => {})),
      },
      {
        how: "six reads on the copy in Tokyo",
        latency: await timeEach(DISTANCE.pages, AT_ONCE, (i) => pageOneByOne(nearby, product(i)).then(() => {})),
      },
    ];
    return {
      roundTripMs: ROUND_TRIP_MS.tokyoToVirginia,
      cases: cases.map(({ how, latency }) => {
        const ms = summary(latency);
        return { how, ...ms, roundTrips: Math.round((10 * ms.p50) / ROUND_TRIP_MS.tokyoToVirginia) / 10 };
      }),
    };
  } finally {
    await overLink.close();
    await nearby.close();
  }
}

/** Opens every connection of the pool, so the first pages do not pay for it. */
async function warm(sql: SQL): Promise<void> {
  await Promise.all(Array.from({ length: AT_ONCE }, () => sql`SELECT pg_sleep(0.05)`));
}
