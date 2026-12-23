import { beforeEach, expect, test } from "bun:test";
import { deleteAttempt, loadAttempts, newAttempt, saveAttempt } from "./store.ts";

const KEY = "lab.attempts.v1";
const STEPS = [{ points: [{ id: "a" }] }, { points: [{ id: "b" }] }];

function browser(setItem?: () => void) {
  const kept = new Map<string, string>();
  globalThis.window = new EventTarget() as Window & typeof globalThis;
  globalThis.localStorage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: setItem ?? ((key: string, text: string) => kept.set(key, text)),
    removeItem: (key: string) => kept.delete(key),
  } as unknown as Storage;
}

const started = () => ({ ...newAttempt("chat", STEPS), changedAt: 1 });

beforeEach(() => browser());

test("a value that is not a list of runs reads as no runs", () => {
  for (const text of ["null", "{}", "7", "[null]", '[{"id":"x"}]', "not json"]) {
    localStorage.setItem(KEY, text);
    expect(loadAttempts()).toEqual([]);
  }
});

test("a broken run does not hide the others", () => {
  const good = started();
  localStorage.setItem(KEY, JSON.stringify([{ ...good, id: "bad", steps: null }, good]));
  expect(loadAttempts()).toEqual([good]);
});

test("a run that was only opened is not in the list", () => {
  localStorage.setItem(KEY, JSON.stringify([newAttempt("chat", STEPS)]));
  expect(loadAttempts()).toEqual([]);
});

test("a full browser keeps the run for as long as the page is open", () => {
  browser(() => {
    throw new Error("QuotaExceededError");
  });
  const run = started();
  saveAttempt(run);
  expect(loadAttempts()).toEqual([run]);
  deleteAttempt(run.id);
  expect(loadAttempts()).toEqual([]);
});
