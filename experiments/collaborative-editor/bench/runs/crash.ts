import { Crowd } from "../crowd";
import type { Lab } from "../lab";
import { OTHER_PORT, PORT } from "../server-address";

const DOCUMENTS = 20_000;
const PEOPLE = 2;
const EDITS_PER_SECOND = 2000;

/** A server dies while people type, and another one takes all of its documents. */
export async function crash(lab: Lab) {
  const route = { port: PORT };
  const first = await lab.startServer();
  const second = await lab.startServer({ port: OTHER_PORT });
  try {
    const documents = await lab.createDocuments(DOCUMENTS, "Start. ");
    const crowd = await Crowd.open(route, documents, PEOPLE);
    crowd.startTyping(EDITS_PER_SECOND);
    await Bun.sleep(5000);

    route.port = OTHER_PORT;
    await first.stop();
    const back = await returning(crowd);
    await Bun.sleep(2000);
    crowd.stopTyping();
    const result = {
      documents: DOCUMENTS,
      people: crowd.people.length,
      editsPerSecond: EDITS_PER_SECOND,
      back,
      found: await crowd.check(),
    };
    crowd.close();
    console.log(`  ${JSON.stringify(result)}`);
    return result;
  } finally {
    await first.stop();
    await second.stop();
  }
}

/** The time from the crash until half of the people, and then all of them, can type to a server again. */
async function returning(crowd: Crowd) {
  const started = performance.now();
  const since = () => Math.round(performance.now() - started);
  let halfMs: number | undefined;
  const watch = setInterval(() => {
    if (crowd.there >= crowd.people.length / 2) halfMs ??= since();
  }, 10);
  await crowd.arrived().finally(() => clearInterval(watch));
  const allMs = since();
  return { halfMs: halfMs ?? allMs, allMs };
}
