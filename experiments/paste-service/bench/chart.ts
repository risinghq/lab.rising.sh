/** Draws the findings from results.json as the SVGs that the README and the lesson embed. */

import { barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";

const sitting = results.sittings[0]!;
const { fill, backup, expiry } = sitting;
const gb = (bytes: number) => `${(bytes / 1e9).toFixed(bytes < 1e9 ? 2 : 1)} GB`;
const s = (seconds: number) => `${seconds.toLocaleString("en")} s`;
const ms = (n: number) => `${n.toFixed(2)} ms`;
const millions = `${(results.pastes / 1e6).toFixed(0)} million`;
const times = (a: number, b: number) => Math.round(a / b);

const storage = barChart({
  title: `Bodies in the rows make the database ${times(fill.inline.databaseBytes, fill.pointer.databaseBytes)} times larger`,
  subtitle: `The size on disk for ${millions} pastes, with the bodies in the rows or in object storage`,
  description:
    "With the bodies kept in the table, the database and its backup hold every byte of text. With only a pointer kept, both stay small, and the text lives in object storage.",
  bars: [
    { label: "database, bodies in rows", value: fill.inline.databaseBytes, said: gb(fill.inline.databaseBytes) },
    { label: "database, pointers", value: fill.pointer.databaseBytes, said: gb(fill.pointer.databaseBytes) },
    { label: "backup, bodies in rows", value: backup.inline.dumpBytes, said: gb(backup.inline.dumpBytes) },
    { label: "backup, pointers", value: backup.pointer.dumpBytes, said: gb(backup.pointer.dumpBytes) },
  ],
});

const restore = barChart({
  title: "A backup of the bodies takes minutes to make and to restore",
  subtitle: `Seconds to back up and restore ${millions} pastes`,
  description:
    "Postgres writes and reads back every body during a backup and a restore. With pointers only, both take a fraction of the time.",
  bars: [
    { label: "backup, bodies in rows", value: backup.inline.dumpSeconds, said: s(backup.inline.dumpSeconds) },
    { label: "restore, bodies in rows", value: backup.inline.restoreSeconds, said: s(backup.inline.restoreSeconds) },
    { label: "backup, pointers", value: backup.pointer.dumpSeconds, said: s(backup.pointer.dumpSeconds) },
    { label: "restore, pointers", value: backup.pointer.restoreSeconds, said: s(backup.pointer.restoreSeconds) },
  ],
});

const { inline, pointer } = expiry;
const perSecond = (n: number) => `${n.toLocaleString("en")} a second`;
const cleanupRatios = results.sittings.map((one) => times(one.expiry.pointer.rowsPerSecond, one.expiry.inline.rowsPerSecond));
const cleanup = barChart({
  title: `Expired pastes delete ${Math.min(...cleanupRatios)} to ${Math.max(...cleanupRatios)} times faster when the body is not in the row`,
  subtitle: `Rows deleted a second in the first sitting, ten thousand at a time, while eight readers keep reading`,
  description:
    "Deleting a row that holds its body also deletes the body's stored chunks. With only a pointer in the row, each delete touches far fewer pages.",
  bars: [
    { label: "bodies in rows", value: inline.rowsPerSecond, said: perSecond(inline.rowsPerSecond) },
    { label: "pointers", value: pointer.rowsPerSecond, said: perSecond(pointer.rowsPerSecond) },
  ],
});

await Bun.write(new URL("../charts/storage.svg", import.meta.url), storage);
await Bun.write(new URL("../charts/restore.svg", import.meta.url), restore);
await Bun.write(new URL("../charts/cleanup.svg", import.meta.url), cleanup);
