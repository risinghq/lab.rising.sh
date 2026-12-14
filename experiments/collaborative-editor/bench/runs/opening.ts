import type { Lab } from "../lab";
import { PORT } from "../server-address";
import { median, timed } from "../timing";
import { typed } from "../trace";

const TIMES = 11;

/** Opens a document whose last snapshot is more and more edits ago. */
export async function opening(lab: Lab) {
  const results: Record<string, { ms: number; bytes: number }> = {};
  const server = await lab.startServer();
  try {
    for (const edits of [0, 1000, 10_000, 100_000, 400_000]) {
      const id = await lab.createEdited(
        lab.trace.text,
        typed(lab.trace, edits),
      );
      const times: number[] = [];
      let bytes = 0;
      for (let i = 0; i < TIMES; i++) {
        const { ms, value } = await timed(() => open(id));
        times.push(ms);
        bytes = value;
      }
      results[`${edits}edits`] = { ms: median(times), bytes };
      console.log(
        `  ${edits} edits ${JSON.stringify(results[`${edits}edits`])}`,
      );
    }
  } finally {
    await server.stop();
  }
  return results;
}

async function open(id: number): Promise<number> {
  const response = await fetch(`http://127.0.0.1:${PORT}/docs/${id}`);
  if (!response.ok) throw new Error(`The document answered ${response.status}`);
  return (await response.arrayBuffer()).byteLength;
}
