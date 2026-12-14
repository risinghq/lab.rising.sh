import { seeded } from "@lab/bench-kit/random";
import { expect, test } from "bun:test";
import { apply, type Change, compose, composeAll, transform } from "./change";

const random = seeded(7);
const below = (limit: number) => Math.floor(random() * limit);
const word = () =>
  Array.from({ length: 1 + below(3) }, () => "abcdefgh"[below(8)]).join("");

/** Short texts and many parts, so that edits often meet at one spot. */
function changeOf(text: string): Change {
  const parts: Change = [];
  let left = text.length;
  while (left > 0 && random() < 0.8) {
    const length = 1 + below(Math.min(3, left));
    if (random() < 0.4) parts.push(word());
    parts.push(random() < 0.5 ? length : -length);
    left -= length;
  }
  if (random() < 0.4) parts.push(word());
  return composeAll([parts, []]);
}

const CASES = 20_000;

test("two edits of one text give the same text in both orders", () => {
  for (let i = 0; i < CASES; i++) {
    const text = word() + word();
    const [ana, ben] = [changeOf(text), changeOf(text)];
    const benAfterAna = apply(apply(text, ana), transform(ben, ana, false));
    const anaAfterBen = apply(apply(text, ben), transform(ana, ben, true));
    expect({ text, ana, ben, result: benAfterAna }).toEqual({
      text,
      ana,
      ben,
      result: anaAfterBen,
    });
  }
});

test("a composed change moves others as its parts do", () => {
  for (let i = 0; i < CASES; i++) {
    const text = word() + word();
    const late = changeOf(text);
    const first = changeOf(text);
    const second = changeOf(apply(text, first));
    const both = compose(first, second);
    const result = apply(apply(text, first), second);
    expect(apply(text, both)).toBe(result);

    const oneByOne = transform(transform(late, first, false), second, false);
    const atOnce = transform(late, both, false);
    expect({
      text,
      first,
      second,
      late,
      result: apply(result, atOnce),
    }).toEqual({
      text,
      first,
      second,
      late,
      result: apply(result, oneByOne),
    });
  }
});
