// Keeps this browser and the account equal. Answers are written to the browser
// first, so a run works offline and the account catches up later.

import {
  LIMITS,
  mergeRecords,
  type SyncRecord,
  type SyncReply,
  type SyncRequest,
} from "../../shared/records.ts";
import { onDrillChange } from "../drills/store.ts";
import { onAttemptsChange } from "../practice/store.ts";
import { call } from "./api.ts";
import { localRecords, removeRecord, saveRecord } from "./records.ts";
import { NEW_STATE, readState, writeState, type AccountState } from "./state.ts";

/** The reader stops for this long before their answer is sent. */
const QUIET_MS = 3000;
/** Moving between pages does not ask again before this. */
const FRESH_MS = 15_000;

/** What the account has not seen. Changes to records it knows come before new ones. */
function unsent({ agreed, deleted }: AccountState): SyncRecord[] {
  const changed = localRecords().filter(({ key, changedAt }) => agreed[key] !== changedAt);
  return [
    ...deleted.map((key) => ({ key, changedAt: Date.now(), body: null })),
    ...changed.filter(({ key }) => key in agreed),
    ...changed.filter(({ key }) => !(key in agreed)),
  ];
}

/** One request and its reply. Answers whether there is more to exchange. */
async function exchange(): Promise<boolean> {
  const state = readState();
  if (!state) return false;
  const sent = unsent(state).slice(0, LIMITS.batch);
  const request: SyncRequest = { since: state.cursor, records: sent };
  const reply = await call<SyncReply>("sync", request);
  // The reader may have signed out or deleted a run while the request was away.
  const now = readState();
  if (!now) return false;

  const { agreed } = state;
  for (const { key, changedAt, body } of sent) {
    if (!body) delete agreed[key];
    else if (!reply.refused.includes(key)) agreed[key] = changedAt;
  }
  const deleted = now.deleted.filter((key) => !sent.some((r) => r.key === key && !r.body));
  const local = new Map(localRecords().map((record) => [record.key, record]));
  for (const record of reply.records) {
    const ours = local.get(record.key);
    if (deleted.includes(record.key)) continue;
    saveRecord(ours ? mergeRecords(ours, record) : record);
    if (record.body) agreed[record.key] = record.changedAt;
    else delete agreed[record.key];
  }
  const next = { agreed, deleted, cursor: reply.cursor, syncedAt: Date.now() };
  writeState(next);
  return reply.more || (reply.refused.length === 0 && unsent(next).length > 0);
}

/** Throws when the account does not answer or no longer knows this browser. */
export async function sync(): Promise<void> {
  // Two tabs that sync at once would overwrite each other's state.
  await navigator.locks.request("lab-sync", async () => {
    while (await exchange());
  });
}

/** The browser has just signed in: gives the account what is here, and takes what it has. */
export async function join(): Promise<void> {
  await navigator.locks.request("lab-sync", () => writeState(NEW_STATE));
  await sync();
}

/**
 * Signs out, and takes the answers that the account keeps off this browser. Throws
 * before that when the account cannot take the last of them.
 */
export async function leave(): Promise<void> {
  await sync();
  const { agreed = {} } = readState() ?? {};
  await call("sign-out");
  writeState(undefined);
  for (const { key, changedAt } of localRecords()) {
    if (agreed[key] === changedAt) removeRecord(key);
  }
}

/** Syncs while the reader works. After a failure, the next change or page tries again. */
export function keepInSync(): void {
  const start = () => void sync().catch(() => {});
  const syncIfChanged = () => {
    const state = readState();
    if (state && unsent(state).length > 0) start();
  };
  const syncIfStale = () => {
    const state = readState();
    if (state && Date.now() - state.syncedAt > FRESH_MS) start();
    else syncIfChanged();
  };

  let timer = 0;
  const syncSoon = () => {
    clearTimeout(timer);
    timer = window.setTimeout(syncIfChanged, QUIET_MS);
  };
  onAttemptsChange(syncSoon);
  onDrillChange(syncSoon);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) syncIfChanged();
    else syncIfStale();
  });
  syncIfStale();
}
