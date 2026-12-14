export interface Position {
  distance: number;
  id: number;
}

/** Keeps the nearest few candidates after a position, nearest first. Ties go to the lower id. */
export class Nearest<Candidate extends Position> {
  readonly found: Candidate[] = [];

  constructor(
    private readonly limit: number,
    private readonly after: Position | null,
  ) {}

  /** No candidate beyond this distance can still get in. */
  get reach(): number {
    return this.found.length < this.limit
      ? Infinity
      : this.found[this.limit - 1]!.distance;
  }

  admits(distance: number, id: number): boolean {
    if (this.after && !isBefore(this.after, distance, id)) return false;
    const last = this.found[this.limit - 1];
    return !last || !isBefore(last, distance, id);
  }

  add(candidate: Candidate): void {
    let at = this.found.length;
    while (
      at > 0 &&
      !isBefore(this.found[at - 1]!, candidate.distance, candidate.id)
    )
      at--;
    this.found.splice(at, 0, candidate);
    if (this.found.length > this.limit) this.found.pop();
  }
}

const isBefore = (position: Position, distance: number, id: number) =>
  position.distance < distance ||
  (position.distance === distance && position.id < id);
