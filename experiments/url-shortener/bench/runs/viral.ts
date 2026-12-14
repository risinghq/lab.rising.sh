import { flushRedis } from "../containers";
import { Fleet } from "../fleet";
import { load } from "../load";
import { open } from "../requests";

/** One link gets 50,000 opens a second, starting with every cache empty. */
export async function viralLink(code: string) {
  await flushRedis();
  const fleet = await Fleet.start();
  const result = await load({
    perSecond: 50_000,
    seconds: 20,
    counts: fleet.counts,
    send: (n) => open(fleet.servers, code, n),
  });
  await fleet.stop();
  return result;
}
