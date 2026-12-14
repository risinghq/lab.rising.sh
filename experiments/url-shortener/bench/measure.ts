import { cpus } from "node:os";
import { start, stop } from "./containers";
import { unknownCodes } from "./runs/bot";
import { aliasRaces, distinctCodes } from "./runs/creates";
import { campaignExpires, viralLinkExpires } from "./runs/expiry";
import { hitRates } from "./runs/hit-rate";
import { oneServerOverHttp } from "./runs/http";
import { postgresStopped } from "./runs/postgres-lost";
import { redisEmptied, redisSilent } from "./runs/redis-lost";
import { viralLink } from "./runs/viral";
import { seedLinks } from "./seed";

const LINKS = 2_000_000;

async function measure() {
  const codes = await seedLinks(LINKS);
  const runs = {
    distinctCodes,
    aliasRaces,
    viralLink: () => viralLink(codes[0]!),
    viralLinkExpires,
    campaignExpires,
    unknownCodes,
    hitRates: () => hitRates(codes),
    oneServerOverHttp: () => oneServerOverHttp(codes),
    redisSilent: () => redisSilent(codes),
    redisEmptied: () => redisEmptied(codes),
    postgresStopped: () => postgresStopped(codes),
  };
  const only = Bun.argv.slice(2);
  const results: Record<string, unknown> = { links: LINKS, machine: cpus()[0]!.model, cores: cpus().length };
  for (const [name, run] of Object.entries(runs)) {
    if (only.length && !only.includes(name)) continue;
    console.log(name);
    results[name] = await run();
  }
  return results;
}

/** Indented JSON with each list of numbers on one line. */
function readable(results: unknown): string {
  const json = JSON.stringify(results, null, 2);
  return json.replace(/\[[\d\s,.]+\]/g, (list) => list.replace(/\s+/g, " ")) + "\n";
}

try {
  await start();
  const results = await measure();
  await Bun.write(new URL("../results.json", import.meta.url), readable(results));
} finally {
  await stop();
}
process.exit(0);
