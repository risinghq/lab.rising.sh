import { FAMOUS, type Lab, PEOPLE } from "../lab";
import { openLoad, rounded, startServers } from "../processes";

const PER_SECOND = 5000;
const WINDOW_SECONDS = 2;
const WINDOWS = 45;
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
    result[name] = await windows(lab);
    await servers.stop();
  }
  return { windowSeconds: WINDOW_SECONDS, lostIn: LOST_IN, ...result };
}

/** A window starts on time, also when the one before still waits for answers. */
async function windows(lab: Lab): Promise<object[]> {
  const results: Promise<object>[] = [];
  let began = 0;
  for (let window = 0; window < WINDOWS; window++) {
    const load = await openLoad(lab, {
      perSecond: PER_SECOND,
      warmSeconds: 0,
      seconds: WINDOW_SECONDS,
      traffic: { way: "feed", from: FAMOUS + 1, to: PEOPLE },
    });
    began ||= performance.now();
    await Bun.sleep(began + window * WINDOW_SECONDS * 1000 - performance.now());
    const { result } = load.run();
    if (window === LOST_IN) await lab.redis.send("FLUSHALL", []);
    results.push(
      result.then(async ({ statuses, latency }) => {
        await load.close();
        const share = (status: string) =>
          rounded((statuses[status] ?? 0) / (PER_SECOND * WINDOW_SECONDS));
        return {
          busy: share("503"),
          unanswered: share("unanswered"),
          p50Ms: latency.at(0.5),
          p99Ms: latency.at(0.99),
        };
      }),
    );
  }
  return Promise.all(results);
}
