import type { DocumentStore, Edit } from "./store";

/** A document whose edits go to the log. */
export interface Logged {
  /** The log has every edit up to this version. */
  stored(version: number): void;
  /** The log has other edits, or may have. Nothing more of this document is written. */
  lost(): void;
}

/**
 * Writes the edits of all documents to the log, in order. One write runs at a
 * time, and the edits that arrive meanwhile form the next one.
 */
export class LogWriter {
  private waiting = new Map<Logged, Edit[]>();
  private writing = false;

  constructor(private readonly store: DocumentStore) {}

  add(document: Logged, edit: Edit): void {
    const edits = this.waiting.get(document);
    if (edits) edits.push(edit);
    else this.waiting.set(document, [edit]);
    if (!this.writing) void this.write();
  }

  private async write() {
    this.writing = true;
    while (this.waiting.size) {
      const batch = [...this.waiting];
      this.waiting = new Map();
      if (await this.append(batch.flatMap(([, edits]) => edits)))
        for (const [document, edits] of batch) settle(document, edits);
      // One of the documents moved to another server. Each is tried on its own.
      else
        await Promise.all(
          batch.map(async ([document, edits]) => {
            if (await this.append(edits)) settle(document, edits);
            else this.lose(document);
          }),
        );
    }
    this.writing = false;
  }

  private async append(edits: Edit[]): Promise<boolean> {
    try {
      return await this.store.append(edits);
    } catch (error) {
      // The edits may be in the log or not. Who reads the log again will know.
      console.error("The log did not answer:", error);
      return false;
    }
  }

  private lose(document: Logged) {
    // An edit that waits follows one that is not in the log.
    this.waiting.delete(document);
    document.lost();
  }
}

function settle(document: Logged, edits: Edit[]) {
  document.stored(edits.at(-1)!.version);
}
