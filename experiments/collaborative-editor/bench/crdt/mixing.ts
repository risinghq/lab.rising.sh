import { seeded } from "@lab/bench-kit/random";
import { type Copy, forEachKind } from "./copies";

const ROUNDS = 1_000;
const WORDS = ["milk", "eggs"] as const;

type Write = (word: string, open: () => Copy) => Copy;

/** Two people write a word at the same spot, offline. How often do the letters mix? */
export async function mixing() {
  const result = {
    rounds: ROUNDS,
    ...(await forEachKind((create) => ({
      forwards: countMixed(create, forwards),
      backwards: countMixed(create, backwards),
      backwardsReopened: countMixed(create, backwardsReopened),
    }))),
  };
  console.log(`  ${JSON.stringify(result)}`);
  return result;
}

const forwards: Write = (word, open) => {
  const copy = open();
  [...word].forEach((letter, i) => copy.edit(i ? [i, letter] : [letter]));
  return copy;
};

/** Each letter goes in front of the one before it, as new items on a list do. */
const backwards: Write = (word, open) => {
  const copy = open();
  for (const letter of [...word].toReversed()) copy.edit([letter]);
  return copy;
};

/** The same, but the page is opened again for each letter, with a new id. */
const backwardsReopened: Write = (word, open) =>
  [...word].toReversed().reduce<Copy>((before, letter) => {
    const copy = open();
    copy.receive(before.missedBy());
    copy.edit([letter]);
    return copy;
  }, open());

function countMixed(create: (author: number) => Copy, write: Write): number {
  const random = seeded(5);
  const open = () => create(1 + Math.floor(random() * 2 ** 31));
  let mixed = 0;
  for (let round = 0; round < ROUNDS; round++) {
    const copies = WORDS.map((word) => write(word, open));
    const updates = copies.map((copy) => copy.missedBy());
    const texts = copies.map((copy) => {
      for (const update of updates) copy.receive(update);
      return copy.text();
    });
    if (texts[0] !== texts[1]) throw new Error("The copies differ");
    if (!WORDS.every((word) => texts[0]!.includes(word))) mixed++;
  }
  return mixed;
}
