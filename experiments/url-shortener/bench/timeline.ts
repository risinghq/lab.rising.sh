import type { Counts } from "./counted";

/** One number per second for each status, and for the reads of each system. */
export interface Columns {
  [status: string]: number[];
  postgresReads: number[];
  redisReads: number[];
}

/** Splits a run into seconds. An answer counts in the second it was due. */
export class Timeline {
  private readonly answers: Map<number, number>[] = [];
  /** The fleet's totals at the start of each second. */
  private readonly starts: { postgresReads: number; redisReads: number }[] = [];

  constructor(private readonly counts?: Counts) {}

  nextSecond(): void {
    this.answers.push(new Map());
    this.starts.push(this.totals());
  }

  answer(second: number, status: number): void {
    const answers = this.answers[second]!;
    answers.set(status, (answers.get(status) ?? 0) + 1);
  }

  statuses(): Record<string, number> {
    const totals: Record<string, number> = {};
    for (const answers of this.answers) {
      for (const [status, count] of answers) totals[status] = (totals[status] ?? 0) + count;
    }
    return totals;
  }

  columns(): Columns {
    const byStatus = Object.keys(this.statuses()).map((status) => [
      status,
      this.answers.map((answers) => answers.get(Number(status)) ?? 0),
    ]);
    const marks = [...this.starts, this.totals()];
    const perSecond = (key: "postgresReads" | "redisReads") =>
      this.starts.map((start, i) => marks[i + 1]![key] - start[key]);
    return {
      ...Object.fromEntries(byStatus),
      postgresReads: perSecond("postgresReads"),
      redisReads: perSecond("redisReads"),
    };
  }

  private totals() {
    return {
      postgresReads: this.counts?.postgresReads ?? 0,
      redisReads: this.counts?.redisReads ?? 0,
    };
  }
}
