import { Link } from "@lab/bench-kit/link";
import { SQL } from "bun";
import { Client } from "../../src/client";
import { Editor } from "../../src/editor";
import { move } from "../../src/move";
import { Crowd } from "../crowd";
import type { Lab } from "../lab";
import { OTHER_PORT, PORT } from "../server-address";
import { median, until } from "../timing";
import { typed } from "../trace";

/** The median between Azure's East US and Japan East, as in the multi-region experiment. */
const ROUND_TRIP_MS = 162;
const PEOPLE_LINK = 15501;
const LOG_LINK = 15502;
const TOKYO = { directory: "/var/tmp/collaborative-editor-tokyo", port: 15435 };
const KEYS = 300;
const KEY_EVERY_MS = 125;
const DOCUMENTS = 40;
const HISTORY = 10_000;
const TYPE_SECONDS = 2;

/** Two reporters sit side by side in Tokyo, and their document lives in Virginia. Then it moves to them. */
export async function far(lab: Lab) {
  const cpus = lab.cpus.load;
  const link = (target: number, port: number) =>
    Link.start({ target, port, roundTripMs: ROUND_TRIP_MS, cpus });
  const tokyo = await lab.another(TOKYO);
  const links = [
    await link(PORT, PEOPLE_LINK),
    await link(lab.postgres.port, LOG_LINK),
  ];
  const database = lab.database.replace(
    String(lab.postgres.port),
    String(LOG_LINK),
  );
  const virginiaLog = new SQL(database, { max: 4 });
  const virginia = await lab.startServer();
  try {
    const seen = async (port: number) => {
      const [id] = await lab.createDocuments(1, "");
      return typeSideBySide(`http://127.0.0.1:${port}/docs/${id}`);
    };
    const near = await seen(PORT);
    const away = await seen(PEOPLE_LINK);

    const lone = await lab.startServer({ port: OTHER_PORT, database });
    const onlyServerMoved = await seen(OTHER_PORT).finally(() => lone.stop());

    const server = await tokyo.startServer({ port: OTHER_PORT });
    try {
      const moves = await moveAll(lab, virginiaLog, tokyo.sql);
      const [id] = await lab.createDocuments(1, "");
      await move({
        documentId: id!,
        from: virginiaLog,
        to: tokyo.sql,
        place: "tokyo",
      });
      const moved = await typeSideBySide(
        `http://127.0.0.1:${OTHER_PORT}/docs/${id}`,
      );
      const result = {
        roundTripMs: ROUND_TRIP_MS,
        seenMs: { near, away, onlyServerMoved, moved },
        moves,
      };
      console.log(`  ${JSON.stringify(result)}`);
      return result;
    } finally {
      await server.stop();
    }
  } finally {
    await virginia.stop();
    await virginiaLog.close();
    for (const each of links) await each.stop();
    await tokyo.close();
  }
}

/** One types at a steady pace, and the other notes when each letter shows. */
async function typeSideBySide(url: string) {
  const open = (name: string, onChange?: () => void) => {
    const editor = Editor.open(crypto.randomUUID(), "", 0);
    const client = new Client(editor, { url, name, onChange });
    client.connect();
    return client;
  };
  const sent: number[] = [];
  const delays: number[] = [];
  const writer = open("Writer");
  const reader = open("Reader", () => {
    while (delays.length < reader.editor.text.length)
      delays.push(performance.now() - sent[delays.length]!);
  });
  try {
    await until(() => writer.live && reader.live, "both are live");
    while (sent.length < KEYS) {
      sent.push(performance.now());
      writer.edit(sent.length > 1 ? [sent.length - 1, "a"] : ["a"]);
      await Bun.sleep(KEY_EVERY_MS);
    }
    await until(() => delays.length === KEYS, "every letter shows");
    return spread(delays);
  } finally {
    writer.disconnect();
    reader.disconnect();
  }
}

/** Moves documents one after another while two people type in each. */
async function moveAll(lab: Lab, from: SQL, to: SQL) {
  const history = typed(lab.trace, HISTORY);
  const moves: { copyMs: number; closedMs: number; backMs: number }[] = [];
  const found = { typed: 0, missing: 0, twice: 0, differentTexts: 0 };
  let openInBoth = 0;
  for (let i = 0; i < DOCUMENTS; i++) {
    const documentId = await lab.createEdited("", history);
    const route = { port: PEOPLE_LINK };
    const crowds = [
      await Crowd.open(route, [documentId], 1),
      await Crowd.open(route, [documentId], 1),
    ];
    for (const crowd of crowds) crowd.startTyping(5);
    await Bun.sleep(TYPE_SECONDS * 1000);

    const started = performance.now();
    const { closedMs } = await move({ documentId, from, to, place: "tokyo" });
    const total = performance.now() - started;
    route.port = OTHER_PORT;
    // Whoever only reads is not told by the log.
    await fetch(`http://127.0.0.1:${PORT}/docs/${documentId}/close`, {
      method: "POST",
    });
    await Promise.all(crowds.map((crowd) => crowd.arrived()));
    moves.push({
      copyMs: Math.round(total - closedMs),
      closedMs,
      backMs: Math.round(performance.now() - started - total + closedMs),
    });
    await Bun.sleep(TYPE_SECONDS * 1000);
    for (const crowd of crowds) crowd.stopTyping();
    const people = crowds.flatMap((crowd) => crowd.people);
    await until(
      () => people.every(({ client }) => client.editor.saved),
      "everything is saved",
    );
    for (const crowd of crowds) {
      const each = await crowd.check();
      for (const key of Object.keys(found) as (keyof typeof found)[])
        found[key] += each[key];
    }
    const old = await fetch(`http://127.0.0.1:${PORT}/docs/${documentId}`);
    if (old.ok) openInBoth++;
    for (const crowd of crowds) crowd.close();
  }
  const over = (key: keyof (typeof moves)[0]) =>
    spread(moves.map((each) => each[key]));
  return {
    documents: DOCUMENTS,
    edits: HISTORY,
    copyMs: over("copyMs"),
    closedMs: over("closedMs"),
    backMs: over("backMs"),
    openInBoth,
    found,
  };
}

function spread(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  return {
    half: Math.round(median(values)),
    p99: Math.round(sorted[Math.floor(sorted.length * 0.99)]!),
    longest: Math.round(sorted.at(-1)!),
  };
}
