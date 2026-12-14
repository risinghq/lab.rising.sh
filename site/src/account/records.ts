// What this browser holds, as records that an account can keep.

import { isSyncRecord, mergeRecords, same, type SyncRecord } from "../../shared/records.ts";
import { deleteDrill, loadDrills, saveDrill, type DrillRecord } from "../drills/store.ts";
import { deleteAttempt, loadAttempts, saveAttempt, type Attempt } from "../practice/store.ts";
import { readState, writeState } from "./state.ts";

/** Undefined for a run that the reader opened and left untouched. */
function timeOf(attempt: Attempt): number | undefined {
  const worked = attempt.steps.some((step) => step.text || step.edges);
  return attempt.changedAt ?? attempt.finishedAt ?? (worked ? attempt.startedAt : undefined);
}

function recordOf(key: string, changedAt: number, value: Attempt | DrillRecord): SyncRecord {
  const { changedAt: _, ...body } = value;
  return { key, changedAt, body };
}

/** Every record of this browser that an account has room for. */
export function localRecords(): SyncRecord[] {
  const attempts = loadAttempts().flatMap((attempt) => {
    const time = timeOf(attempt);
    return time === undefined ? [] : recordOf(`attempt:${attempt.id}`, time, attempt);
  });
  const drills = Object.entries(loadDrills()).map(([id, drill]) =>
    recordOf(`drill:${id}`, drill.changedAt ?? 0, drill),
  );
  return [...attempts, ...drills].filter(isSyncRecord);
}

const idIn = (key: string) => key.slice(key.indexOf(":") + 1);

/** Keeps a record in this browser, in place of the one with the same key. */
export function saveRecord({ key, changedAt, body }: SyncRecord): void {
  if (!body) return removeRecord(key);
  const value = { ...body, changedAt };
  if (key.startsWith("drill:")) saveDrill(idIn(key), value as unknown as DrillRecord);
  else saveAttempt(value as unknown as Attempt);
}

export function removeRecord(key: string): void {
  if (key.startsWith("drill:")) deleteDrill(idIn(key));
  else deleteAttempt(idIn(key));
}

/** Deletes a run for the reader: here now, and in the account at the next sync. */
export function deleteRun(id: string): void {
  const state = readState();
  if (state) writeState({ ...state, deleted: [...state.deleted, `attempt:${id}`] });
  deleteAttempt(id);
}

/** The attempt with the work of both copies. Undefined when `theirs` adds nothing. */
export function mergeAttempts(ours: Attempt, theirs: Attempt): Attempt | undefined {
  const asRecord = (copy: Attempt) => recordOf("attempt:", timeOf(copy) ?? 0, copy);
  const merged = mergeRecords(asRecord(ours), asRecord(theirs));
  if (same(merged, asRecord(ours))) return undefined;
  return { ...(merged.body as unknown as Attempt), changedAt: merged.changedAt };
}
