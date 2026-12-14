import { Crowd, type Person } from "../crowd";
import type { Lab } from "../lab";
import { OTHER_PORT, PORT } from "../server-address";

const DOCUMENTS = 100;
const FROZEN_MS = 5000;
const AFTER_MS = 3000;

/**
 * A server stops for a while, another one takes its documents, and then the
 * first one goes on as if nothing had happened.
 */
export async function frozen(lab: Lab) {
  const route = { port: PORT };
  const first = await lab.startServer();
  const second = await lab.startServer({ port: OTHER_PORT });
  try {
    const documents = await lab.createDocuments(DOCUMENTS, "Start. ");
    const crowd = await Crowd.open(route, documents, 2);
    const half = crowd.people.length / 2;
    const typists = crowd.people.slice(0, half);
    const readers = crowd.people.slice(half);

    for (const pid of first.pids) process.kill(pid, "SIGSTOP");
    route.port = OTHER_PORT;
    const newcomers = await Crowd.open(route, documents, 1);
    for (const person of [...newcomers.people, ...typists]) person.type();
    await Bun.sleep(FROZEN_MS);
    for (const pid of first.pids) process.kill(pid, "SIGCONT");
    await Bun.sleep(AFTER_MS);

    const current = new Map(
      newcomers.people.map(({ document, version }) => [document, version]),
    );
    const behind = (people: Person[]) => ({
      people: people.length,
      behind: people.filter(
        ({ document, version }) => version < current.get(document)!,
      ).length,
    });
    const afterwards = {
      whereSomeoneTyped: behind(typists),
      whereNobodyTyped: behind(readers),
    };
    // A router has to make the first server leave these documents.
    for (const { client } of readers) {
      client.disconnect();
      client.connect();
    }
    const result = {
      documents: DOCUMENTS,
      ...afterwards,
      found: { before: await crowd.check(), after: await newcomers.check() },
    };
    newcomers.close();
    crowd.close();
    console.log(`  ${JSON.stringify(result)}`);
    return result;
  } finally {
    await first.stop();
    await second.stop();
  }
}
