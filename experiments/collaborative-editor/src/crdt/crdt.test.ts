import { seeded } from "@lab/bench-kit/random";
import { expect, test } from "bun:test";
import { apply, type Change } from "../change";
import type { Update } from "./run";
import { CrdtText } from "./text";
import { decode, encode } from "./wire";

const random = seeded(11);
const below = (limit: number) => Math.floor(random() * limit);
const word = () =>
  Array.from({ length: 1 + below(3) }, () => "abcdé🙂"[below(5)]).join("");

/** One insert and one delete, often at the same spot as someone else's. */
function changeOf(length: number): Change {
  const at = below(length + 1);
  const change: Change = at ? [at] : [];
  if (random() < 0.7) change.push(word());
  const count = below(Math.min(4, length - at + 1));
  if (count) change.push(-count);
  return change;
}

/** Every update arrives, in its own order for each copy, and some of them twice. */
function shuffled<T>(items: T[]): T[] {
  return [...items, ...items.filter(() => random() < 0.2)]
    .map((item) => ({ item, at: random() }))
    .sort((a, b) => a.at - b.at)
    .map(({ item }) => item);
}

/** Sends an update the way the network would. */
const sent = (update: Update) => decode(encode(update));

const copies = (count: number) =>
  Array.from({ length: count }, (_, i) => new CrdtText(i * 1_000_003 + 1));

test("a copy changes as the plain text does", () => {
  for (let round = 0; round < 200; round++) {
    const copy = new CrdtText(1);
    let text = "";
    for (let i = 0; i < 60; i++) {
      const change = changeOf(text.length);
      text = apply(text, change);
      copy.edit(change);
      expect(copy.toString()).toBe(text);
      expect(copy.length).toBe(text.length);
    }
  }
});

test("copies agree after the same updates in any order", () => {
  for (let round = 0; round < 2_000; round++) {
    const all = copies(3);
    const updates = all.map((): Update[] => []);
    for (let step = 0; step < 4; step++) {
      for (const [i, copy] of all.entries())
        for (let edits = below(4); edits > 0; edits--)
          updates[i]!.push(sent(copy.edit(changeOf(copy.length))));
      // Some updates reach some copies while everyone still types.
      for (const copy of all)
        for (const update of updates.flat())
          if (random() < 0.3) copy.receive(update);
    }
    for (const copy of all) shuffled(updates.flat()).forEach((u) => copy.receive(u));

    const [first, ...others] = all;
    for (const other of others) {
      expect(other.toString()).toBe(first!.toString());
      expect(other.version()).toEqual(first!.version());
    }
    const late = new CrdtText(99);
    late.receive(sent(first!.since()));
    expect(late.toString()).toBe(first!.toString());
  }
});

test("two copies that were apart need only what the other one misses", () => {
  for (let round = 0; round < 2_000; round++) {
    const [ana, ben] = copies(2) as [CrdtText, CrdtText];
    ben.receive(sent(ana.edit(["the same text"])));
    for (let i = 0; i < 6; i++) {
      ana.edit(changeOf(ana.length));
      ben.edit(changeOf(ben.length));
    }
    const forBen = sent(ana.since(ben.version()));
    const forAna = sent(ben.since(ana.version()));
    ana.receive(forAna);
    ben.receive(forBen);
    expect(ana.toString()).toBe(ben.toString());
    expect(forBen.runs.every(({ author }) => author === ana.author)).toBe(true);
  }
});

test.each([
  ["forwards", (letters: string[]) => letters.map((l, i): Change => (i ? [i, l] : [l]))],
  ["backwards", (letters: string[]) => letters.toReversed().map((l): Change => [l])],
])("words typed %s at one spot do not mix", (_, typed) => {
  const [ana, ben] = copies(2) as [CrdtText, CrdtText];
  const type = (copy: CrdtText, text: string) =>
    typed([...text]).map((change) => copy.edit(change));
  const fromAna = type(ana, "milk");
  const fromBen = type(ben, "eggs");
  fromBen.forEach((update) => ana.receive(update));
  fromAna.forEach((update) => ben.receive(update));
  expect(ana.toString()).toBe(ben.toString());
  expect(["milkeggs", "eggsmilk"]).toContain(ana.toString());
});

test("a deletion reaches a copy that got the letters on another way", () => {
  const [ana, ben] = copies(2) as [CrdtText, CrdtText];
  const typed = ana.edit(["word"]);
  ana.edit([-4]);
  const everything = ana.since();
  ben.receive(typed);
  ben.receive(everything);
  expect(ben.toString()).toBe("");
});

test("an update that comes too early waits for what it points at", () => {
  const [ana, ben, cy] = copies(3) as [CrdtText, CrdtText, CrdtText];
  const first = ana.edit(["one"]);
  ben.receive(first);
  const second = ben.edit([3, " two"]);
  const erased = ben.edit([-1]);
  cy.receive(erased);
  cy.receive(second);
  expect(cy.toString()).toBe("");
  cy.receive(first);
  expect(cy.toString()).toBe("ne two");
});
