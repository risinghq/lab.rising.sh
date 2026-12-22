// What every prompt does with the reader's words: it puts them in, and it
// checks that the words the model gives back are theirs.

/** The words inside a tag that they cannot close. Nothing when there are none. */
export function tag(name: string, words: string): string[] {
  const inside = words.trim().replaceAll("</", "< /");
  return inside ? [`<${name}>\n${inside}\n</${name}>`] : [];
}

/** Words alone, so that case, punctuation and line breaks do not matter. */
const plain = (words: string) =>
  words
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The words of a passage, in order. */
export const wordsOf = (passage: string): string[] => plain(passage).split(" ").filter(Boolean);

/**
 * True when the phrase is the passage with words left out, in the same order:
 * "asks for a page" is cut from "asks the API for a page".
 */
export function isCutFrom(phrase: string, passage: string): boolean {
  const rest = plain(passage).split(" ");
  const words = plain(phrase).split(" ");
  return words.every((word) => {
    const at = rest.indexOf(word);
    rest.splice(0, at + 1);
    return at >= 0;
  });
}

/**
 * True when the reader wrote every sentence of the quote. A passage starts at a
 * word and can end inside one, so "worker" is in "two workers". The model joins
 * passages with "...", and sometimes leaves a sentence out without saying so.
 * That stops evidence that the model made up.
 */
export function isQuoted(quote: string, words: string): boolean {
  const said = ` ${plain(words)}`;
  const parts = quote
    .split(/\.\.\.|…|(?<=[.!?])\s/)
    .map(plain)
    .filter(Boolean);
  return parts.length > 0 && parts.every((part) => said.includes(` ${part}`));
}
