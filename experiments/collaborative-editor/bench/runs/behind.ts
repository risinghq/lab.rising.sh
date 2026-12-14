import { Client } from "../../src/client";
import { Editor } from "../../src/editor";
import type { ToEditor } from "../../src/messages";
import { away } from "../away";
import type { Lab } from "../lab";
import { PORT } from "../server-address";
import { timed, until } from "../timing";
import { type } from "../typing";

/** People in other documents on the same server. */
const OTHERS = { documents: 100, people: 3, typists: 3, perSecond: 500 };

/** Someone returns after a long time, with edits of their own, while others type elsewhere. */
export async function behind(lab: Lab) {
  const { text, missed, written } = away(lab.trace);
  const id = await lab.createEdited(text, missed);
  await lab.saveSnapshot(id);
  const url = `http://127.0.0.1:${PORT}/docs/${id}`;
  const server = await lab.startServer();
  try {
    const replay = await receiveReplay(url);
    const alone = await type(lab, server, OTHERS);

    const returns: number[] = [];
    let typing = true;
    const meanwhile = type(lab, server, OTHERS).finally(() => (typing = false));
    do {
      // Only the first one brings the sentences. They would pile up.
      returns.push(await comeBack(url, text, returns.length ? [] : written));
    } while (typing);
    const result = {
      missed: missed.length,
      replay,
      backMs: returns[0],
      returns: returns.length,
      others: { alone: alone.seenMs, meanwhile: (await meanwhile).seenMs },
    };
    console.log(`  ${JSON.stringify(result)}`);
    return result;
  } finally {
    await server.stop();
  }
}

/** The time until the editor has everything, and the log has what was written in it. */
async function comeBack(
  url: string,
  text: string,
  written: ReturnType<typeof away>["written"],
): Promise<number> {
  const editor = Editor.open(crypto.randomUUID(), text, 0);
  const client = new Client(editor, { url, name: "Ana" });
  if (written.length) client.edit(written);
  const { ms } = await timed(() => {
    client.connect();
    return until(() => client.live && editor.saved, "the editor is up to date");
  });
  client.disconnect();
  return ms;
}

/** Joins without an editor, to see only what the server sends. */
async function receiveReplay(url: string) {
  let messages = 0;
  let bytes = 0;
  const { ms } = await timed(() => {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    const socket = new WebSocket(`${url.replace("http", "ws")}/live`);
    socket.onopen = () => {
      const session = crypto.randomUUID();
      socket.send(JSON.stringify({ join: { session, name: "Ben", from: 0 } }));
    };
    socket.onmessage = ({ data }) => {
      messages++;
      bytes += data.length;
      if ((JSON.parse(data) as ToEditor).live) socket.close();
    };
    socket.onclose = () =>
      messages ? resolve() : reject(new Error("No replay"));
    return promise;
  });
  return { ms, messages, bytes };
}
