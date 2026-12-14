/** One typed character. Nobody else ever gives a character the same two numbers. */
export interface Id {
  author: number;
  /** How many characters this author typed before it. */
  clock: number;
}

/**
 * Characters that one author typed one after the other. The first has the id in
 * `author` and `clock`, and each next one counts one more.
 */
export interface Run {
  author: number;
  clock: number;
  length: number;
  /** Null once deleted. The ids stay, because other characters point at them. */
  text: string | null;
  /** What stood on each side when this was typed. Null is the edge of the text. */
  left: Id | null;
  right: Id | null;
}

export interface Range {
  author: number;
  clock: number;
  length: number;
}

/** What one copy tells another. The order of updates, and one that comes twice, change nothing. */
export interface Update {
  runs: Run[];
  deleted: Range[];
}

/** For each author, how many of their characters a copy has. */
export type Version = Map<number, number>;

export const endOf = ({ clock, length }: Range): number => clock + length;

export const lastOf = (run: Range): Id => ({
  author: run.author,
  clock: endOf(run) - 1,
});

export const isSame = (a: Id | null, b: Id | null): boolean =>
  a === b || (a?.author === b?.author && a?.clock === b?.clock);

/** The run without its first characters. Each character was typed after the one before it. */
export function dropFirst(run: Run, count: number): Run {
  if (count <= 0) return run;
  const clock = run.clock + count;
  return {
    author: run.author,
    clock,
    length: run.length - count,
    text: run.text && run.text.slice(count),
    left: { author: run.author, clock: clock - 1 },
    right: run.right,
  };
}

/** Whether the second run goes on where the first stops, so that one run can hold both. */
export function continues(first: Run, second: Run): boolean {
  return (
    first.author === second.author &&
    endOf(first) === second.clock &&
    (first.text === null) === (second.text === null) &&
    isSame(second.left, lastOf(first)) &&
    isSame(second.right, first.right)
  );
}
