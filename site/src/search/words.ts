const COMMON = new Set(
  "a an and are at be by can do does for from how i in is it my of on or pick choose should that the this to use we what when where which why will with you".split(
    " ",
  ),
);

/** The words of a question that say what it is about, or all of them when none does. */
export function searchWords(text: string): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const kept = words.filter((word) => !COMMON.has(plain(word)));
  return kept.length > 0 ? kept : words;
}

/**
 * Pagefind answers a word it does not know with the longest known word that starts it, so
 * "qwxyz" finds "q". A real match shares most of the word: "idempotency" and "idempotent".
 */
export function isMatch(word: string, found: string): boolean {
  const [a, b] = [singular(plain(word)), plain(found)];
  let shared = 0;
  while (shared < a.length && a[shared] === b[shared]) shared++;
  return shared >= Math.min(a.length, Math.max(4, Math.ceil(a.length * 0.6)));
}

const plain = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const singular = (word: string) => word.replace(/s$/, "");
