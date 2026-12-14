import { expect, test } from "bun:test";
import { isSyncRecord, mergeRecords, type SyncRecord } from "./records.ts";

/** Small numbers, so that equal times and equal values happen often. */
function random(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((state / 2_147_483_648) * below);
  };
}

function anyRun(pick: (below: number) => number): SyncRecord {
  const step = () => ({ text: `answer ${pick(3)}`, changedAt: pick(3), seconds: pick(20) });
  const body = {
    current: pick(3),
    seconds: pick(5),
    ...(pick(2) && { finishedAt: pick(5) }),
    steps: [step(), step()],
  };
  return { key: "attempt:a", changedAt: pick(3), body: pick(8) ? body : null };
}

function anyDrill(pick: (below: number) => number): SyncRecord {
  const stars = ["built", "dodged", "spotted"].filter(() => pick(2));
  const body = { stars, picks: { failure: pick(3) }, built: pick(2) === 1 };
  return { key: "drill:b", changedAt: pick(3), body };
}

test("a merge gives the same record in any order and any number of times", () => {
  const pick = random(7);
  for (const any of [anyRun, anyDrill]) {
    for (let i = 0; i < 2000; i++) {
      const [a, b, c] = [any(pick), any(pick), any(pick)];
      const ab = mergeRecords(a, b);
      expect(mergeRecords(b, a)).toEqual(ab);
      expect(mergeRecords(ab, b)).toEqual(ab);
      expect(mergeRecords(ab, c)).toEqual(mergeRecords(a, mergeRecords(b, c)));
    }
  }
});

test("two devices that work on different steps both keep their work", () => {
  const run = (changedAt: number, steps: object[]) =>
    ({ key: "attempt:a", changedAt, body: { seconds: 0, steps } }) as SyncRecord;
  const untouched = { text: "", seconds: 0 };
  const written = (text: string, changedAt: number) => ({ text, changedAt, seconds: 30 });
  const phone = run(5, [written("phone", 5), untouched]);
  const desk = run(9, [untouched, written("desk", 9)]);
  expect(mergeRecords(phone, desk)).toEqual(run(9, [written("phone", 5), written("desk", 9)]));
});

test("a deleted run stays deleted when another browser still writes to it", () => {
  const deleted: SyncRecord = { key: "attempt:a", changedAt: 1, body: null };
  const written: SyncRecord = { key: "attempt:a", changedAt: 9, body: { seconds: 1, steps: [] } };
  expect(mergeRecords(deleted, written).body).toBeNull();
});

test("the account refuses what it could not merge", () => {
  const body = { seconds: 1, steps: [] };
  expect(isSyncRecord({ key: "attempt:a", changedAt: 1, body })).toBe(true);
  expect(isSyncRecord({ key: "attempt:a", changedAt: 1, body: null })).toBe(true);
  expect(isSyncRecord({ key: "other:a", changedAt: 1, body })).toBe(false);
  expect(isSyncRecord({ key: "attempt:a", changedAt: "1", body })).toBe(false);
  expect(isSyncRecord({ key: "attempt:a", changedAt: 1, body: { seconds: 1 } })).toBe(false);
  expect(isSyncRecord({ key: "drill:a", changedAt: 1, body: null })).toBe(false);
  const long = { ...body, text: "x".repeat(70_000) };
  expect(isSyncRecord({ key: "attempt:a", changedAt: 1, body: long })).toBe(false);
});
