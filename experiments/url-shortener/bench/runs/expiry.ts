import { flushRedis } from "../containers";
import { endAtExpiry, Fleet, keepForADay } from "../fleet";
import { load, type LoadResult } from "../load";
import { seeded } from "../popularity";
import { create, open } from "../requests";
import { longUrl } from "../seed";

const EXPIRES_AFTER = 10;
const POLICIES = { endAtExpiry, keepForADay };

/** Opens `links` links that all expire in the middle of the run. */
async function run(policy: keyof typeof POLICIES, links: number, perSecond: number) {
  await flushRedis();
  const fleet = await Fleet.start({ sharedTtl: POLICIES[policy] });
  const aliases = Array.from({ length: links }, (_, i) => `${policy}-${links}-${i}`);
  const expiresAt = new Date(Date.now() + (EXPIRES_AFTER + 5) * 1000);
  await Promise.all(
    aliases.map((alias, i) =>
      create(fleet.servers[i % 20]!, { url: longUrl(alias), alias, expiresAt }),
    ),
  );
  await Bun.sleep(expiresAt.getTime() - EXPIRES_AFTER * 1000 - Date.now());

  const random = seeded(1);
  const result = await load({
    perSecond,
    seconds: EXPIRES_AFTER * 3,
    counts: fleet.counts,
    send: (n) => open(fleet.servers, aliases[Math.floor(random() * links)]!, n),
  });
  await fleet.stop();
  return result;
}

async function both(links: number, perSecond: number): Promise<Record<string, LoadResult>> {
  return {
    endAtExpiry: await run("endAtExpiry", links, perSecond),
    keepForADay: await run("keepForADay", links, perSecond),
  };
}

export const viralLinkExpires = () => both(1, 50_000);
export const campaignExpires = () => both(1000, 2000);
