import { FAMOUS, type Lab, PEOPLE } from "../lab";
import { openLoad, rounded, startServers } from "../processes";

const PER_SECOND = 5000;
const WINDOW_SECONDS = 2;
const WINDOWS = 15;
const LOST_IN = 2;

const WAYS = {
  everyBuildAtOnce: { connections: 32, builds: { atOnce: 10_000, mayWait: 0 } },
  fixedNumber: { connections: 8, builds: { atOnce: 2, mayWait: 50 } },
};

/** Redis loses every list while people read. Each reader's next visit builds one. */
export async function lost(lab: Lab) {
  const result: Record<string, object> = {};
  for (const [name, settings] of Object.entries(WAYS)) {
    await lab.clear();
    await lab.buildLists();
    const servers = await startServers(lab, settings);
    const windows: object[] = [];
    for (let window = 0; window < WINDOWS; window++) {
      const load = await openLoad(lab, {
        perSecond: PER_SECOND,
        warmSeconds: 0,
        seconds: WINDOW_SECONDS,
        traffic: { way: "feed", from: FAMOUS + 1, to: PEOPLE },
      });
      const { result } = load.run();
      if (window === LOST_IN) await lab.redis.send("FLUSHALL", []);
      const { statuses, latency } = await result;
      await load.close();
      windows.push({
        busy: rounded((statuses["503"] ?? 0) / (PER_SECOND * WINDOW_SECONDS)),
        p50Ms: latency.at(0.5),
        p99Ms: latency.at(0.99),
      });
    }
    result[name] = windows;
    await servers.stop();
  }
  return { windowSeconds: WINDOW_SECONDS, lostIn: LOST_IN, ...result };
}
