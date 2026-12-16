import { STORES, type Lab } from "../lab";
import { timed } from "../timed";

const TIMES = 5000;
const SCANS = 3;

/** Whether long bodies in the rows slow the questions that do not read them. */
export async function queries(lab: Lab) {
  await lab.ensureFilled();
  const out: Record<string, object> = {};
  for (const store of STORES) {
    const sql = lab.sql[store];
    const samples = lab.samples[store];
    const at = (i: number) => samples[i % samples.length]!;
    const scans: number[] = [];
    for (let i = 0; i < SCANS; i++) {
      const started = performance.now();
      await sql`SELECT count(*) FROM pastes WHERE created > now() - interval '1 hour'`;
      scans.push(performance.now() - started);
    }
    out[store] = {
      details: await timed(TIMES, (i) => sql`SELECT owner, created, expires, size FROM pastes WHERE id = ${at(i).id}`),
      latestOfOwner: await timed(TIMES, (i) =>
        sql`SELECT id, created, size FROM pastes WHERE owner = ${at(i).owner} ORDER BY created DESC LIMIT 20`,
      ),
      ...(store === "inline" ? { body: await timed(TIMES, (i) => sql`SELECT body FROM pastes WHERE id = ${at(i).id}`) } : {}),
      lastHourScanMs: Number(Math.min(...scans).toPrecision(3)),
    };
  }
  return out;
}
