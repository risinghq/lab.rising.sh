import type { Order } from "./search";

export interface Settings {
  port: number;
  /** Processes that answer searches. They share one copy of the snapshot. */
  searchers: number;
  /** The directory of the snapshot. */
  snapshot: string;
  order: Order;
  /** Follows this database's changes. Without one, the snapshot is all there is. */
  database: string | null;
  pollMs: number;
}
