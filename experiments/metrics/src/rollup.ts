/** What an hour of readings keeps: enough to draw the mean, the peak and the dip. */
export interface Hour {
  min: number;
  max: number;
  sum: number;
  count: number;
}

/** Rolls points up into one record for each hour, keyed by the hour's start in seconds. */
export class Rollup {
  readonly hours = new Map<number, Hour>();

  add(time: number, value: number): void {
    const start = time - (time % 3600);
    const hour = this.hours.get(start);
    if (!hour) return void this.hours.set(start, { min: value, max: value, sum: value, count: 1 });
    if (value < hour.min) hour.min = value;
    if (value > hour.max) hour.max = value;
    hour.sum += value;
    hour.count++;
  }
}
