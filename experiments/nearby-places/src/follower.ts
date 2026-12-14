import { SQL } from "bun";
import { changedId } from "./pgoutput";
import type { Change } from "./place";
import { readPlaces } from "./places-table";

const READ_AT_ONCE = 10_000;

export interface FollowerOptions {
  database: string;
  /** The slot that holds every change since the snapshot. It is only copied, never read. */
  slot: string;
  pollMs: number;
  apply: (changes: Change[]) => void;
}

/** Brings an index up to date with Postgres, and keeps it there. */
export class Follower {
  private readonly sql: SQL;
  private readonly slotCopy = `follower_${crypto.randomUUID().replaceAll("-", "")}`;
  private hasCopy = false;
  private caughtUp = Promise.withResolvers<void>();

  constructor(private readonly options: FollowerOptions) {
    // A temporary slot belongs to one connection, so there is only one.
    this.sql = new SQL(options.database, { max: 1, idleTimeout: 0 });
  }

  /** Resolves once the index has every change that was waiting. */
  get ready(): Promise<void> {
    return this.caughtUp.promise;
  }

  async follow(): Promise<never> {
    while (true) {
      try {
        if (!this.hasCopy) await this.copySlot();
        const more = await this.poll();
        if (more) continue;
        this.caughtUp.resolve();
      } catch (error) {
        // Postgres dropped the copy with the connection. The next one replays from
        // the snapshot, and a change that is applied twice does no harm.
        this.hasCopy = false;
        console.error(`Cannot follow: ${(error as Error).message}`);
      }
      await Bun.sleep(this.options.pollMs);
    }
  }

  private async copySlot(): Promise<void> {
    // The old copy may survive when only a query failed.
    await this.sql`
      SELECT pg_drop_replication_slot(slot_name) FROM pg_replication_slots
      WHERE slot_name = ${this.slotCopy} AND active_pid = pg_backend_pid()`;
    await this.sql`
      SELECT pg_copy_logical_replication_slot(${this.options.slot}, ${this.slotCopy}, true)`;
    this.hasCopy = true;
  }

  /** Applies changes that wait, and says whether there were any. */
  private async poll(): Promise<boolean> {
    const messages: [Buffer][] = await this.sql`
      SELECT data FROM pg_logical_slot_get_binary_changes(
        ${this.slotCopy}, NULL, ${READ_AT_ONCE},
        'proto_version', '1', 'publication_names', 'places_changed')`.values();
    const ids = new Set<number>();
    for (const [message] of messages) {
      const id = changedId(message);
      if (id !== null) ids.add(id);
    }
    if (ids.size) this.options.apply(await readPlaces(this.sql, [...ids]));
    return messages.length > 0;
  }
}
