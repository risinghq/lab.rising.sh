import type { Change } from "./change";

/** The documents: a log of edits for each, and a snapshot of the text. */
export interface DocumentStore {
  create(text: string): Promise<number>;

  /** What a server needs to go on from the newest version. */
  latest(id: number): Promise<Latest | null>;

  /** The newest text. */
  read(id: number): Promise<{ version: number; text: string } | null>;

  /** The oldest edits of a range, at most `limit`. */
  edits(id: number, range: EditRange): Promise<LoggedEdit[]>;

  /** Adds edits to the log, all or none. Returns false when another server took one of the versions. */
  append(edits: Edit[]): Promise<boolean>;

  /** Writes the newest text down, and forgets edits that are past their time. */
  saveSnapshot(id: number): Promise<void>;
}

export interface Edit {
  documentId: number;
  version: number;
  session: string;
  change: Change;
  /** Of the text after the edit. */
  length: number;
}

export interface Latest {
  version: number;
  /** Of the text at that version. */
  length: number;
  snapshotVersion: number;
}

export type LoggedEdit = Pick<Edit, "version" | "session" | "change">;

export interface EditRange {
  after: number;
  through: number;
  limit: number;
}
