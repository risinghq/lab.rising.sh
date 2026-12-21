import { GUARD, type Guard } from "../../src/guarded-store";
import { runFleet, type KindResult } from "../gateways";
import { FLEET, PLAN, type Lab } from "../lab";

/** 100 requests at once, and 10 a second after that. */
const LIMIT = { capacity: 100, rate: 10 };
const BEFORE = 15;
const DOWN = 10;
const AFTER = 10;

/** Keys at half of their limit that use every gateway, the same on one gateway, and a script at 100 times its limit. */
const KINDS = [
  { name: "spread", keys: 480, perSecond: 2400 },
  { name: "pinned", keys: 480, perSecond: 2400, pinned: true },
  { name: "runaway", keys: 1, perSecond: 1000 },
];

const GUARDS: Record<string, Guard | null> = {
  none: null,
  timeout: { ...GUARD, failures: Number.MAX_SAFE_INTEGER },
  timeoutAndBreaker: GUARD,
};

/** Redis hangs for ten seconds. In a second run its process dies and starts again ten seconds later. */
export async function outage(lab: Lab) {
  const result: Record<string, unknown> = {};
  for (const [name, guard] of Object.entries(GUARDS)) {
    result[name] = {
      hangs: await during(lab, guard, async () => {
        process.kill(lab.redis.pid, "SIGSTOP");
        await Bun.sleep(DOWN * 1000);
        process.kill(lab.redis.pid, "SIGCONT");
      }),
      dies: await during(lab, guard, async () => {
        await lab.redis.stop();
        await Bun.sleep(DOWN * 1000);
        await lab.startAgain();
      }),
    };
    console.log(`  ${name} ${JSON.stringify(result[name])}`);
  }
  return result;
}

async function during(lab: Lab, guard: Guard | null, fail: () => Promise<void>) {
  await lab.clear();
  const { phases, waiting, unanswered } = await runFleet(
    {
      urls: [lab.redis.url],
      fleet: FLEET,
      plan: { ...PLAN, all: LIMIT },
      kinds: KINDS,
      guard,
      phases: [BEFORE, BEFORE + DOWN, BEFORE + DOWN + AFTER],
    },
    lab.gatewayCpus,
    async (startAt) => {
      await Bun.sleep(startAt + BEFORE * 1000 - Date.now());
      await fail();
    },
  );
  const [before, down, after] = phases.map((phase) =>
    Object.fromEntries(Object.entries(phase).map(([name, count]) => [name, summary(count)])),
  );
  return { before, down, after, waiting, unanswered };
}

const summary = ({ allowed, refused, latency }: KindResult) => ({
  allowed,
  refused,
  p50: latency.at(0.5),
  p99: latency.at(0.99),
  longest: latency.at(1),
});
