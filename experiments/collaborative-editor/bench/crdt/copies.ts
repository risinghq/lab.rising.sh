import * as Y from "yjs";
import type { Change } from "../../src/change";
import { CrdtText } from "../../src/crdt/text";
import { decode, encode } from "../../src/crdt/wire";

/** One person's copy of a text, whoever wrote the code behind it. */
export interface Copy {
  edit(change: Change): void;
  /** The bytes that bring another copy up to date, or a new one. */
  missedBy(other?: Copy): Uint8Array;
  receive(update: Uint8Array): void;
  text(): string;
  /** Calls back with the size of the update of each edit made from now on. */
  watch(onEdit: (bytes: number) => void): void;
}

export class OurCopy implements Copy {
  readonly crdt: CrdtText;
  private onEdit?: (bytes: number) => void;

  constructor(author: number) {
    this.crdt = new CrdtText(author);
  }

  edit(change: Change): void {
    const update = this.crdt.edit(change);
    this.onEdit?.(encode(update).byteLength);
  }

  missedBy(other?: OurCopy): Uint8Array {
    return encode(this.crdt.since(other?.crdt.version()));
  }

  receive(update: Uint8Array): void {
    this.crdt.receive(decode(update));
  }

  text(): string {
    return this.crdt.toString();
  }

  watch(onEdit: (bytes: number) => void): void {
    this.onEdit = onEdit;
  }
}

export class YjsCopy implements Copy {
  readonly document = new Y.Doc();

  constructor(author: number) {
    this.document.clientID = author;
  }

  edit(change: Change): void {
    this.document.transact(() => {
      const text = this.document.getText();
      let at = 0;
      for (const part of change)
        if (typeof part === "string") {
          text.insert(at, part);
          at += part.length;
        } else if (part > 0) at += part;
        else text.delete(at, -part);
    });
  }

  missedBy(other?: YjsCopy): Uint8Array {
    return Y.encodeStateAsUpdate(
      this.document,
      other && Y.encodeStateVector(other.document),
    );
  }

  receive(update: Uint8Array): void {
    Y.applyUpdate(this.document, update);
  }

  text(): string {
    return this.document.getText().toString();
  }

  // Yjs encodes an update for each edit as soon as somebody listens.
  watch(onEdit: (bytes: number) => void): void {
    this.document.on("update", (update: Uint8Array) =>
      onEdit(update.byteLength),
    );
  }
}

export const KINDS = { ours: OurCopy, yjs: YjsCopy };
export type Kind = keyof typeof KINDS;

// Random in a real editor, and as large as these.
export const AUTHORS = [2_891_336_453, 3_721_904_117, 1_204_552_981] as const;

export async function forEachKind<T>(
  work: (create: (author: number) => Copy, kind: Kind) => T | Promise<T>,
): Promise<Record<Kind, T>> {
  return {
    ours: await work((author) => new OurCopy(author), "ours"),
    yjs: await work((author) => new YjsCopy(author), "yjs"),
  };
}
