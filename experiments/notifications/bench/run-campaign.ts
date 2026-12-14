/** A process that makes the messages of a campaign. Someone may kill it. */
import { SQL } from "bun";
import { makeMessages, nextPart } from "../src/campaign";
import { MAKER } from "./maker";

export type Noted = "in the same transaction" | "after the messages" | "before the messages";

const PART = 1000;
const { database, noted }: { database: string; noted: Noted } = JSON.parse(Bun.env.SETTINGS!);
const sql = new SQL(database, { max: 1 });
await sql`SELECT set_config('application_name', ${MAKER}, false)`;
process.send!("ready");
while (noted === "in the same transaction" ? await nextPart(sql, 1, PART) : await inTwoSteps()) {}

async function inTwoSteps(): Promise<boolean> {
  const [{ reached, done }] = await sql`SELECT reached, done FROM campaigns WHERE id = 1`;
  if (done) return false;
  if (noted === "before the messages") await note(reached + PART);
  const last = await makeMessages(sql, 1, reached, PART);
  if (noted === "after the messages" && last) await note(last);
  if (last === null) await sql`UPDATE campaigns SET done = true WHERE id = 1`;
  return last !== null;
}

function note(reached: number) {
  return sql`UPDATE campaigns SET reached = ${reached} WHERE id = 1`;
}
