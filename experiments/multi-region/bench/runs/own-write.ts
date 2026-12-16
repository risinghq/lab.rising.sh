import { SQL } from "bun";
import { placeOrder } from "../../src/shop";
import type { Lab } from "../lab";
import { DISTANCE } from "../settings";
import { nextOrder, summary, timeEach } from "../timing";

const AT_ONCE = 8;

const CASES = [
  { how: "Virginia answers before Tokyo has the order", standbys: "", commit: "on" },
  { how: "Virginia answers once Tokyo shows the order", standbys: "tokyo", commit: "remote_apply" },
];

/** A shopper in Tokyo places an order in Virginia, then at once lists their orders from the copy in Tokyo. */
export async function ownWrite(lab: Lab) {
  const results = [];
  for (const { how, standbys, commit } of CASES) {
    await lab.waitFor(standbys);
    await lab.sql.unsafe(`ALTER DATABASE shop SET synchronous_commit = '${commit}'`);
    const writes = new SQL(lab.virginiaUrl("tokyo"), { max: AT_ONCE });
    const reads = new SQL(lab.copyUrl("tokyo"), { max: AT_ONCE });
    let missing = 0;
    try {
      const write = await timeEach(DISTANCE.ownWrites, AT_ONCE, async () => {
        const id = nextOrder();
        await placeOrder(writes, id, 1, "tokyo");
        const found = await reads`SELECT 1 FROM orders WHERE id = ${id}`;
        if (!found.length) missing++;
      });
      results.push({ how, writes: DISTANCE.ownWrites, missing, writeAndReadMs: summary(write) });
    } finally {
      await writes.close();
      await reads.close();
    }
  }
  await lab.sql.unsafe(`ALTER DATABASE shop RESET synchronous_commit`);
  await lab.waitFor("");
  return { cases: results };
}
