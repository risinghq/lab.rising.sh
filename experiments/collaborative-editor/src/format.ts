import type { Change } from "./change";

/** Turns a mark, such as bold, on or off for the characters from `from` up to `to`. */
export interface Format {
  from: number;
  to: number;
  mark: string;
  on: boolean;
}

/**
 * `format` for the text that already has `change`. Text inserted inside the
 * range joins it, and text inserted at either end stays out.
 */
export function moveFormat(format: Format, change: Change): Format[] {
  let { from, to } = format;
  let read = 0;
  for (const part of change) {
    if (typeof part === "string") {
      if (read <= format.from) from += part.length;
      if (read < format.to) to += part.length;
    } else {
      if (part < 0) {
        from -= deletedBefore(format.from, read, -part);
        to -= deletedBefore(format.to, read, -part);
      }
      read += Math.abs(part);
    }
  }
  return kept({ ...format, from, to });
}

/**
 * What `change` inserts inside the range of an earlier `format` takes its mark.
 * The positions are for the text after `change`.
 */
export function inheritFormat(change: Change, format: Format): Format[] {
  const inherited: Format[] = [];
  let read = 0;
  let at = 0;
  for (const part of change) {
    if (typeof part === "string") {
      if (format.from < read && read < format.to)
        inherited.push({ ...format, from: at, to: at + part.length });
      at += part.length;
    } else {
      read += Math.abs(part);
      at += Math.max(part, 0);
    }
  }
  return inherited;
}

/** `earlier` for a text that already has `later`, which wins where both set one mark. */
export function yieldTo(earlier: Format, later: Format): Format[] {
  if (earlier.mark !== later.mark) return [earlier];
  return [
    ...kept({ ...earlier, to: Math.min(earlier.to, later.from) }),
    ...kept({ ...earlier, from: Math.max(earlier.from, later.to) }),
  ];
}

function deletedBefore(position: number, start: number, length: number) {
  return Math.max(0, Math.min(length, position - start));
}

function kept(format: Format): Format[] {
  return format.from < format.to ? [format] : [];
}
