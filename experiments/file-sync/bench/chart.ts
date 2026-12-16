/** Draws the findings from results.json as the SVGs that the README embeds. */

import { barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";

const sitting = results.sittings[0]!;
const mb = (n: number) =>
  n < 2 ** 20 ? `${Math.round(n / 2 ** 10)} KB` : `${(n / 2 ** 20).toFixed(n < 10 * 2 ** 20 ? 1 : 0)} MB`;
const total = (pick: (pair: (typeof sitting.releases.pairs)[number]) => number) =>
  sitting.releases.pairs.reduce((sum, pair) => sum + pick(pair), 0);
const CHUNKERS = Object.keys(sitting.shift.edits["added in the middle"]) as (keyof typeof sitting.shift.edits["added in the middle"])[];

const middle = sitting.shift.edits["added in the middle"];
const shift = barChart({
  title: "Five added bytes resend half the file unless the cuts follow the content",
  subtitle: `Bytes sent after "hello" is added in the middle of one ${mb(sitting.shift.bytes)} file`,
  description: `Parts of a fixed size all move by five bytes after the edit, so every part past it looks new. Cuts chosen by the bytes themselves fall in the same places after the edit, so only the part that holds it is sent. With 64 KB parts that is ${mb(middle["content 64 KB"])}.`,
  bars: CHUNKERS.map((name) => ({ label: name, value: middle[name], said: mb(middle[name]) })),
});

const changed = total((pair) => pair.sent["whole file"]);
const releases = barChart({
  title: "Sending only changed files does most of the work on source code",
  subtitle: `Bytes sent to update CPython's source from ${results.releases[0]} to ${results.releases.at(-1)}, one release at a time`,
  description: `Each update changes a few hundred of about 4,500 files. Sending whole changed files sends ${mb(changed)}. Content parts of 64 KB send ${mb(total((pair) => pair.sent["content 64 KB"]))}, because most source files are smaller than one part.`,
  bars: [
    { label: "every file", value: total((pair) => pair.bytes), said: mb(total((pair) => pair.bytes)) },
    ...(
      [
        ["changed files", "whole file"],
        ["fixed 64 KB parts", "fixed 64 KB"],
        ["content 64 KB parts", "content 64 KB"],
      ] as const
    ).map(([label, name]) => {
      const sent = total((pair) => pair.sent[name]);
      return { label, value: sent, said: mb(sent) };
    }),
  ],
});

const history = sitting.history;
const stored = barChart({
  title: "Every past version costs little when each part is stored once",
  subtitle: `Bytes the server keeps for all ${history.releases} releases`,
  description: `A full copy of each release takes ${mb(history.fullCopies)}. Storing each distinct file once takes ${mb(history.stored["whole file"])}, and storing each distinct 64 KB part once takes ${mb(history.stored["content 64 KB"])}.`,
  bars: [
    { label: "a full copy each", value: history.fullCopies, said: mb(history.fullCopies) },
    { label: "each file once", value: history.stored["whole file"], said: mb(history.stored["whole file"]) },
    { label: "each 64 KB part once", value: history.stored["content 64 KB"], said: mb(history.stored["content 64 KB"]) },
  ],
});

await Bun.write(new URL("../charts/shift.svg", import.meta.url), shift);
await Bun.write(new URL("../charts/releases.svg", import.meta.url), releases);
await Bun.write(new URL("../charts/history.svg", import.meta.url), stored);
