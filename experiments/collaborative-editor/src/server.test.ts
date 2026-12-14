import { seeded } from "@lab/bench-kit/random";
import { afterEach, expect, test } from "bun:test";
import { apply, type Change, composeAll } from "./change";
import { Client } from "./client";
import { Closed } from "./messages";
import { serve } from "./server";
import type { DocumentStore, Edit, EditRange } from "./store";

/** A log in memory, which answers late like a database does. */
class MemoryStore implements DocumentStore {
  log: Edit[] = [];
  snapshot = { version: 0, text: "" };

  async create(text: string) {
    this.snapshot = { version: 0, text };
    return 1;
  }

  async latest() {
    await Bun.sleep(1);
    const { version, text } = this.now();
    return {
      version,
      length: text.length,
      snapshotVersion: this.snapshot.version,
    };
  }

  async read() {
    await Bun.sleep(1);
    return this.now();
  }

  async edits(_: number, { after, through, limit }: EditRange) {
    await Bun.sleep(1);
    return this.log
      .filter(({ version }) => version > after && version <= through)
      .slice(0, limit);
  }

  async append(edits: Edit[]) {
    await Bun.sleep(2);
    if (edits[0]!.version <= this.now().version) return false;
    this.log.push(...edits);
    return true;
  }

  async saveSnapshot() {
    this.snapshot = this.now();
  }

  private now() {
    const { version, text } = this.snapshot;
    const newer = this.log.filter((edit) => edit.version > version);
    return {
      version: version + newer.length,
      text: apply(text, composeAll(newer.map(({ change }) => change))),
    };
  }
}

const running: { stop(closeAll: boolean): unknown }[] = [];
const clients: Client[] = [];
afterEach(() => {
  for (const client of clients.splice(0)) client.disconnect();
  for (const server of running.splice(0)) server.stop(true);
});

function start(store: DocumentStore, snapshotEvery = 40): string {
  const server = serve({ port: 0, store, tickMs: 5, snapshotEvery });
  running.push(server);
  return `http://localhost:${server.port}/docs/1`;
}

async function open(
  url: string,
  name = "",
  onRefused?: (reason: number) => void,
): Promise<Client> {
  const client = await Client.open({ url, name, onRefused });
  clients.push(client);
  return client;
}

async function until(holds: () => boolean): Promise<void> {
  while (!holds()) await Bun.sleep(1);
}

const settled = (store: MemoryStore, editors: Client[]) =>
  until(() => {
    const newest =
      store.snapshot.version +
      store.log.filter(({ version }) => version > store.snapshot.version)
        .length;
    return editors.every(
      ({ editor }) => editor.saved && editor.state.version === newest,
    );
  });

test("everyone ends with one text, and no edit is lost or doubled", async () => {
  const store = new MemoryStore();
  await store.create("Once upon a time");
  // Two servers have the document open, as when a router moves it and the old one is slow.
  const urls = [start(store), start(store)];
  const editors = await Promise.all(
    Array.from({ length: 8 }, (_, i) => open(urls[i % 2]!)),
  );
  const random = seeded(3);
  const below = (limit: number) => Math.floor(random() * limit);

  let typed = 0;
  for (let round = 0; round < 400; round++) {
    const client = editors[below(editors.length)]!;
    const { text } = client.editor;
    // Each mark is one of a kind, and edits meet near the start.
    const mark = String.fromCharCode(0x4e00 + typed++);
    const at = below(Math.min(text.length, 12));
    client.edit(at ? [at, mark] : [mark]);
    if (random() < 0.05) {
      client.disconnect();
      setTimeout(() => client.connect(), below(30));
    }
    if (random() < 0.5) await Bun.sleep(below(4));
  }
  // A server learns of the other's edits when it writes, or when it opens the document again.
  for (let round = 0; round < 2; round++) {
    await Bun.sleep(40);
    for (const client of editors) client.disconnect();
    await Bun.sleep(20);
    for (const client of editors) client.connect();
    await until(() => editors.every(({ editor }) => editor.saved));
  }
  await settled(store, editors);

  const { text } = await store.read();
  for (const { editor } of editors) expect(editor.text).toBe(text);
  const marks = [...text].filter((letter) => letter >= "一");
  expect(marks.length).toBe(typed);
  expect(new Set(marks).size).toBe(typed);
}, 20_000);

test("deletes that meet other edits leave one text", async () => {
  const store = new MemoryStore();
  await store.create("The quick brown fox jumps over the lazy dog");
  const url = start(store);
  const editors = await Promise.all(Array.from({ length: 5 }, () => open(url)));
  const random = seeded(5);
  const below = (limit: number) => Math.floor(random() * limit);
  for (let round = 0; round < 300; round++) {
    const client = editors[below(editors.length)]!;
    const at = below(client.editor.text.length - 6) + 1;
    const change: Change =
      random() < 0.4 ? [at, -1 - below(5)] : [at, "abc".slice(below(3))];
    client.edit(change);
    if (random() < 0.5) await Bun.sleep(below(3));
  }
  await settled(store, editors);
  const { text } = await store.read();
  for (const { editor } of editors) expect(editor.text).toBe(text);
}, 20_000);

test("an editor sees where the others are", async () => {
  const store = new MemoryStore();
  await store.create("0123456789");
  const url = start(store);
  const [ana, ben] = [await open(url, "Ana"), await open(url, "Ben")];
  const placeOf = ({ editor }: Client, other: Client) =>
    editor.cursors.get(other.editor.state.session);
  await until(() => ana.live && ben.live);
  ana.moveCursor(8);
  await until(() => placeOf(ben, ana) === 8);
  ben.edit([2, "xy"]);
  expect(placeOf(ben, ana)).toBe(10);
  await until(() => placeOf(ana, ben) === 4);

  const cem = await open(url, "Cem");
  await until(() => placeOf(cem, ana) === 10 && placeOf(cem, ben) === 4);
  ana.disconnect();
  await until(() => placeOf(cem, ana) === undefined);
});

test("an editor that missed more than the log has is refused, and keeps its text", async () => {
  const store = new MemoryStore();
  await store.create("");
  const url = start(store, 1000);
  let refused = 0;
  const dana = await open(url, "Dana", (reason) => (refused = reason));
  dana.disconnect();
  dana.edit(["written on the way"]);
  const ben = await open(url);
  for (const letter of "abc") {
    ben.edit([letter]);
    await until(() => ben.editor.saved);
  }
  ben.disconnect();
  await store.saveSnapshot();
  store.log = store.log.slice(2);
  dana.connect();
  await until(() => refused > 0);
  expect(refused).toBe(Closed.tooOld);
  expect(dana.editor.text).toBe("written on the way");
});
