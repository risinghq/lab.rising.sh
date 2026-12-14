import { Servers } from "@lab/bench-kit/servers";
import { memoryBytes } from "@lab/bench-kit/usage";
import { Client } from "../../src/client";
import { Editor } from "../../src/editor";
import type { Lab } from "../lab";
import { PORT } from "../server-address";
import type { SleeperSettings } from "../sleeper";
import { median, until } from "../timing";

const SLEEPER = new URL("../sleeper.ts", import.meta.url);
const LENGTH = 100_000;
const WRITE_EVERY_MS = 50;
const ALONE_MS = 3000;

/** One of the people stops reading, while much or nothing is written in the document. */
export async function slow(lab: Lab) {
  const server = await lab.startServer();
  try {
    const result = {
      busy: await sleepIn(lab, server, true),
      quiet: await sleepIn(lab, server, false),
    };
    console.log(`  ${JSON.stringify(result)}`);
    return result;
  } finally {
    await server.stop();
  }
}

async function sleepIn(lab: Lab, server: Servers, busy: boolean) {
  const [id] = await lab.createDocuments(1, "");
  const url = `http://127.0.0.1:${PORT}/docs/${id}`;
  const pair = new Pair(url);
  const session = crypto.randomUUID();
  const settings: SleeperSettings = { url, session };
  const sleeper = await Servers.start({
    main: SLEEPER,
    processes: 1,
    cpus: lab.cpus.load,
    settings,
  });
  let writing: Timer | undefined;
  try {
    await until(() => pair.sees(session), "the others see the sleeper");
    if (busy) writing = setInterval(() => pair.write(), WRITE_EVERY_MS);
    await Bun.sleep(ALONE_MS);
    const before = pair.takeDelays();
    const memory = () => memoryBytes(server.pids) / 1e6;
    const memoryBefore = memory();
    let memoryMost = memoryBefore;

    for (const pid of sleeper.pids) process.kill(pid, "SIGSTOP");
    const started = performance.now();
    await until(() => {
      memoryMost = Math.max(memoryMost, memory());
      return !pair.sees(session);
    }, "the server closes the sleeper");
    const closedAfterMs = Math.round(performance.now() - started);
    const meanwhile = pair.takeDelays();
    return {
      closedAfterMs,
      megabytesMeanwhile: (meanwhile.length * LENGTH) / 1e6,
      serverMemoryMb: {
        before: Math.round(memoryBefore),
        most: Math.round(memoryMost),
      },
      ...(busy && {
        othersSeenMs: { before: median(before), meanwhile: median(meanwhile) },
      }),
    };
  } finally {
    clearInterval(writing);
    pair.close();
    await sleeper.stop();
  }
}

/** One who replaces the whole text again and again, and one who watches. */
class Pair {
  private readonly writer: Client;
  private readonly watcher: Client;
  private written = 0;
  private delays: number[] = [];

  constructor(url: string) {
    const open = (name: string, onChange?: () => void) => {
      const editor = Editor.open(crypto.randomUUID(), "", 0);
      const client = new Client(editor, { url, name, onChange });
      client.connect();
      return client;
    };
    this.writer = open("Writer");
    this.watcher = open("Watcher", () =>
      this.delays.push(performance.now() - this.written),
    );
  }

  /** Waits for the last text to arrive, so each delay belongs to one text. */
  write(): void {
    const { editor } = this.writer;
    const { version } = this.watcher.editor.state;
    if (!editor.saved || version !== editor.state.version) return;
    const { length } = editor.text;
    const letter = "ab"[version % 2]!;
    this.written = performance.now();
    this.writer.edit([...(length ? [-length] : []), letter.repeat(LENGTH)]);
  }

  sees(session: string): boolean {
    return this.watcher.editor.cursors.get(session) !== undefined;
  }

  /** The delays since the last call. */
  takeDelays(): number[] {
    return this.delays.splice(0).map((ms) => Number(ms.toFixed(1)));
  }

  close(): void {
    this.writer.disconnect();
    this.watcher.disconnect();
  }
}
