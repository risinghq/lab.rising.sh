import type { Run } from "./run";

/** A run at its place in the text. */
export interface Piece extends Run {
  block: Block;
}

interface Block {
  index: number;
  pieces: Piece[];
  /** Characters in this block that are not deleted. */
  shown: number;
}

const FULL = 64;

/**
 * Every piece in the order of the text, the deleted ones too. Pieces live in
 * blocks, so that a search by position skips a whole block at a time.
 */
export class Order {
  private readonly blocks: Block[] = [{ index: 0, pieces: [], shown: 0 }];

  get length(): number {
    return this.blocks.reduce((sum, { shown }) => sum + shown, 0);
  }

  *[Symbol.iterator](): Iterator<Piece> {
    for (const block of this.blocks) yield* block.pieces;
  }

  /** The piece with the visible character at `position`, and how far into the piece it is. */
  at(position: number): { piece: Piece; offset: number } {
    let offset = position;
    for (const block of this.blocks) {
      if (offset >= block.shown) {
        offset -= block.shown;
        continue;
      }
      for (const piece of block.pieces) {
        const shown = shownOf(piece);
        if (offset < shown) return { piece, offset };
        offset -= shown;
      }
    }
    throw new RangeError(`The text has no character ${position}`);
  }

  /** The piece after this one, or the first piece. */
  after(piece: Piece | null): Piece | null {
    let index = piece ? piece.block.index : 0;
    const at = piece ? piece.block.pieces.indexOf(piece) + 1 : 0;
    const beside = this.blocks[index]!.pieces[at];
    if (beside) return beside;
    while (++index < this.blocks.length) {
      const [first] = this.blocks[index]!.pieces;
      if (first) return first;
    }
    return null;
  }

  isBefore(a: Piece, b: Piece): boolean {
    if (a.block !== b.block) return a.block.index < b.block.index;
    return a.block.pieces.indexOf(a) < a.block.pieces.indexOf(b);
  }

  /** Puts a run after a piece, or at the start of the text. */
  insert(run: Run, after: Piece | null): Piece {
    const block = after ? after.block : this.blocks[0]!;
    const piece: Piece = { ...run, block };
    const at = after ? block.pieces.indexOf(after) + 1 : 0;
    block.pieces.splice(at, 0, piece);
    block.shown += shownOf(piece);
    if (block.pieces.length > FULL) this.halve(block);
    return piece;
  }

  /** Changes a piece, and keeps the count of its block right. */
  update(piece: Piece, change: Partial<Run>): void {
    piece.block.shown -= shownOf(piece);
    Object.assign(piece, change);
    piece.block.shown += shownOf(piece);
  }

  remove(piece: Piece): void {
    const { block } = piece;
    block.pieces.splice(block.pieces.indexOf(piece), 1);
    block.shown -= shownOf(piece);
  }

  private halve(block: Block): void {
    const pieces = block.pieces.splice(FULL / 2);
    const shown = pieces.reduce((sum, piece) => sum + shownOf(piece), 0);
    block.shown -= shown;
    const half = { index: block.index + 1, pieces, shown };
    for (const piece of pieces) piece.block = half;
    this.blocks.splice(half.index, 0, half);
    for (let i = half.index + 1; i < this.blocks.length; i++)
      this.blocks[i]!.index = i;
  }
}

const shownOf = ({ text, length }: Run): number =>
  text === null ? 0 : length;
