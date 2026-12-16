import type { ServerWebSocket } from "bun";
import type { Change, Frame, Line, Removal } from "./protocol";

/** What a server does with a viewer whose connection cannot take more. */
export type Slow = "keep" | "skip" | "cut";

export interface RoomOptions {
  /** Lines are collected for this long and sent as one frame. 0 sends each line at once. */
  bundleMs: number;
  /** The most lines a viewer gets each second. 0 sends all of them. It needs bundles. */
  perViewerPerSecond: number;
  slow: Slow;
  /** A viewer with more than this waiting is slow. */
  slowBytes: number;
}

/** The viewers that one server holds, and what it sends them. */
export class Room {
  readonly viewers = new Set<ServerWebSocket<unknown>>();
  /** Frames not sent to a slow viewer. */
  skipped = 0;
  private lines: Line[] = [];
  private removed: Removal[] = [];
  private readonly most: number;

  constructor(private readonly options: RoomOptions) {
    const { bundleMs, perViewerPerSecond } = options;
    if (perViewerPerSecond && !bundleMs) throw new Error("A sample needs bundles");
    this.most = perViewerPerSecond
      ? Math.max(1, Math.round((perViewerPerSecond * bundleMs) / 1000))
      : Infinity;
    if (bundleMs) setInterval(() => this.send(), bundleMs);
  }

  take(change: Change): void {
    if ("line" in change) this.lines.push(change.line);
    else this.removed.push(change.removed);
    if (!this.options.bundleMs) this.send();
  }

  /** Every viewer gets the same frame, so it is encoded once. */
  private send(): void {
    if (!this.lines.length && !this.removed.length) return;
    const removed = this.removed;
    const bytes = encode({ lines: sample(this.lines, this.most), removed });
    this.lines = [];
    this.removed = [];
    // A slow viewer misses lines, never a removal.
    const removals = removed.length ? encode({ lines: [], removed }) : null;
    const { slow, slowBytes } = this.options;
    for (const viewer of this.viewers) {
      if (slow !== "skip" || viewer.getBufferedAmount() <= slowBytes) viewer.sendBinary(bytes);
      else {
        this.skipped++;
        if (removals) viewer.sendBinary(removals);
      }
    }
  }
}

/** At most so many of the lines, evenly spaced, so a busy second does not become its first lines. */
export function sample<T>(all: T[], most: number): T[] {
  if (all.length <= most) return all;
  const step = all.length / most;
  return Array.from({ length: most }, (_, i) => all[Math.floor(i * step)]!);
}

const encode = (frame: Frame) => Buffer.from(JSON.stringify(frame));
