import { kernelBytes, memoryBytes } from "@lab/bench-kit/usage";
import { WAYS } from "../../src/passing";
import type { Lab } from "../lab";
import { cpuEach, cpuOf, Fleet, Phones, rounded } from "../processes";
import { onlineOf } from "../world";

/** What an app costs that is only connected. */
export async function open(lab: Lab) {
  const result: Record<string, object> = {};
  for (const way of WAYS) {
    const fleet = await Fleet.start(lab, { way });
    const phones = await Phones.open(lab);
    await Bun.sleep(1000);
    const cpuBefore = cpuOf(lab, fleet);
    const before = await memory(lab, fleet);
    const began = performance.now();
    await phones.connect();
    const seconds = (performance.now() - began) / 1000;
    const apps = onlineOf().length;
    const cpuUs = cpuEach(cpuBefore, cpuOf(lab, fleet), apps);
    await Bun.sleep(5000);
    const after = await memory(lab, fleet);
    const channels = Number((await redisFacts(lab)).pubsub_channels);
    result[way] = {
      apps,
      seconds: rounded(seconds),
      cpuUsAnApp: cpuUs,
      bytesAnApp: {
        servers: rounded((after.servers - before.servers) / apps),
        // The phones run on the same machine, so this holds both ends of a connection.
        kernel: rounded((after.kernel - before.kernel) / apps),
        redis: rounded((after.redis - before.redis) / apps),
      },
      channels,
    };
    await phones.close();
    await fleet.stop();
  }
  return result;
}

const memory = async (lab: Lab, fleet: Fleet) => ({
  servers: memoryBytes(fleet.pids),
  kernel: kernelBytes(),
  redis: Number((await redisFacts(lab)).used_memory),
});

async function redisFacts(lab: Lab): Promise<Record<string, string>> {
  const lines = String(await lab.redis.client.send("INFO", ["everything"])).split("\r\n");
  return Object.fromEntries(lines.map((line) => line.split(":")));
}
