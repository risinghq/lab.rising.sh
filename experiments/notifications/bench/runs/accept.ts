import { Histogram } from "@lab/bench-kit/histogram";
import { cpuTimeUs, family } from "@lab/bench-kit/usage";
import { type Lab, PHONES } from "../lab";
import { pace } from "../pace";

const SECONDS = 15;

/** How long another team waits for the answer "accepted". */
export async function accept(lab: Lab) {
  const perSecond: Record<string, object> = {};
  for (const rate of [1000, 5000]) {
    await lab.clear();
    const answers = new Histogram();
    const postgres = family(lab.postgres.pid);
    const before = cpuTimeUs(postgres);
    await pace(rate, SECONDS, async (n) => {
      const from = performance.now();
      const customer = 1 + (n % PHONES);
      await lab.messages.accept({ customer, kind: "code", channel: "text", requestKey: `${rate} ${n}`, usefulFor: 300 });
      answers.add(performance.now() - from);
    });
    perSecond[rate] = {
      p50Ms: answers.at(0.5),
      p99Ms: answers.at(0.99),
      longestMs: answers.at(1),
      postgresCpuUs: Math.round((cpuTimeUs(postgres) - before) / answers.count),
    };
  }
  const [{ bytes }] = await lab.sql`
    SELECT (pg_total_relation_size('messages') / count(*))::int AS bytes FROM messages`;
  return { perSecond, bytesAMessage: bytes };
}
