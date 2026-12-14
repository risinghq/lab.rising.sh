import { encode, CODE_SPACE } from "../../src/base62";
import { flushRedis } from "../containers";
import { Fleet } from "../fleet";
import { load } from "../load";
import { seeded } from "../popularity";
import { open } from "../requests";

async function run(codeFor: () => string) {
  await flushRedis();
  const fleet = await Fleet.start();
  const result = await load({
    perSecond: 2000,
    seconds: 10,
    counts: fleet.counts,
    send: (n) => open(fleet.servers, codeFor(), n),
  });
  await fleet.stop();
  return { ...result, postgresReads: fleet.counts.postgresReads };
}

/** A bot asks for codes that do not exist: one code again and again, or a new one each time. */
export async function unknownCodes() {
  const random = seeded(2);
  const randomCode = () => encode(BigInt(Math.floor(random() * Number(CODE_SPACE))));
  return { sameCode: await run(() => "no-such-link"), newCodes: await run(randomCode) };
}
