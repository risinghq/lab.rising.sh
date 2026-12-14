import type { Change } from "@lab/collaborative-editor/src/change";

/**
 * What a person did to a field, from its text before and after. The caret stands
 * after the last typed character, and it settles which of two equal letters is new.
 */
export function typedChange(before: string, after: string, caret: number): Change {
  const shorter = Math.min(before.length, after.length);
  const tail = Math.min(shorter, after.length - caret);
  let end = 0;
  while (end < tail && before.at(-1 - end) === after.at(-1 - end)) end++;
  if (isLow(after.charCodeAt(after.length - end))) end--;

  let start = 0;
  while (start < shorter - end && before[start] === after[start]) start++;
  if (start > 0 && isHigh(after.charCodeAt(start - 1))) start--;

  const deleted = before.length - end - start;
  const typed = after.slice(start, after.length - end);
  return [start, -deleted, typed].filter(Boolean);
}

// The two halves of an emoji stay together: half a character cannot be sent.
const isHigh = (code: number) => code >= 0xd800 && code < 0xdc00;
const isLow = (code: number) => code >= 0xdc00 && code < 0xe000;
