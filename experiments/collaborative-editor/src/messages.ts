import { type Change, isChange } from "./change";

/** What an editor sends. `base` is the last version it has. */
export type ToServer =
  | { join: { session: string; name: string; from: number } }
  | { edit: { base: number; change: Change } }
  | { cursor: { base: number; at: number } };

/**
 * A step from one version to a later one. Live steps are one edit. A replay
 * joins the edits that others made one after the other, and has no session.
 */
export type Step = [version: number, session: string | null, change: Change];

/** A cursor without a position is gone. */
export interface PersonAt {
  session: string;
  name: string;
  at: number | null;
}

/** What an editor receives. */
export interface ToEditor {
  /** The version that the first step follows. */
  after: number;
  steps: Step[];
  /** Positions in the version after the last step. */
  cursors: PersonAt[];
  /** Set on the last message of a replay. The editor can send from here on. */
  live?: true;
}

/** Why the server closed a connection. */
export const Closed = {
  /** Join again: the server lost the document, or the editor fell behind. */
  again: 4000,
  /** The editor sent something that it should not. */
  invalid: 4001,
  /** The same session joined on another connection. */
  replaced: 4002,
  unknownDocument: 4004,
  /** The log no longer has what the editor missed. */
  tooOld: 4010,
} as const;

const LONGEST_NAME = 80;
const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/;

export function parseMessage(text: string): ToServer | null {
  let value: any;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const { join, edit, cursor } = value ?? {};
  if (join)
    return UUID.test(join.session) &&
      typeof join.name === "string" &&
      join.name.length <= LONGEST_NAME &&
      isCount(join.from)
      ? { join }
      : null;
  if (edit)
    return isCount(edit.base) && isChange(edit.change) ? { edit } : null;
  if (cursor)
    return isCount(cursor.base) && isCount(cursor.at) ? { cursor } : null;
  return null;
}

function isCount(value: unknown): boolean {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}
