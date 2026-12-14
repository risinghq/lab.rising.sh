export interface Settings {
  port: number;
  database: string;
  /** Postgres connections of this process. */
  connections: number;
  /** How long edits are collected before everyone gets them in one message. Zero sends each write of the log at once. */
  tickMs: number;
  /** Edits between two snapshots of a document. */
  snapshotEvery: number;
}
