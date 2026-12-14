import type { Servers } from "@lab/bench-kit/servers";
import { queueOf } from "../../src/messages";
import { Asks } from "../asks";
import { type Lab, PHONES, type Workers } from "../lab";
import { pace, until } from "../pace";
import { ProviderServer } from "../provider";

const SECONDS = 30;
const ASKS_A_SECOND = 500;
const WORKERS = 4;
const KILL_EACH_MS = 300;

const ways: Record<string, { keepsIds: boolean; mistake?: Workers["mistake"] }> = {
  "noted before the call": { keepsIds: false, mistake: "noted before the call" },
  "noted after the call": { keepsIds: false },
  "noted after the call, and the provider knows the id": { keepsIds: true },
};

/** Texts while someone kills a worker every 0.3 seconds. */
export async function doubled(lab: Lab) {
  const results: Record<string, object> = {};
  for (const [name, { keepsIds, mistake }] of Object.entries(ways)) {
    await lab.clear();
    const provider = new ProviderServer({ slowMs: [20, 100], keepsIds });
    const start = () =>
      lab.startWorkers(1, { mail: provider, text: provider }, {
        loanSeconds: 3,
        mistake,
        places: { text: 100 },
        lines: [{ queue: queueOf("code", "text"), channel: "text", places: "text", allowance: null }],
      });
    const workers = await Promise.all(Array.from({ length: WORKERS }, start));
    const asks = new Asks(lab);
    try {
      const asking = pace(ASKS_A_SECOND, SECONDS, (n) =>
        asks.ask({ customer: 1 + (n % PHONES), kind: "code", channel: "text" }),
      );
      const killed = await killInTurn(workers, start, asking);
      await until(async () => (await lab.waiting()) === 0, 60);
      // A call that was noted first may still be open.
      await Bun.sleep(500);
      results[name] = { workersKilled: killed, ...asks.faults(provider) };
    } finally {
      await Promise.all(workers.map((worker) => worker.stop()));
      await provider.stop();
    }
  }
  return results;
}

async function killInTurn(workers: Servers[], start: () => Promise<Servers>, end: Promise<void>): Promise<number> {
  let going = true;
  void end.finally(() => (going = false));
  let killed = 0;
  while (going) {
    const place = killed++ % workers.length;
    await workers[place]!.stop();
    workers[place] = await start();
    await Bun.sleep(KILL_EACH_MS);
  }
  await end;
  return killed;
}
