import type { ServerWebSocket } from "bun";
import type { Person } from "./live-document";
import type { ToEditor } from "./messages";

/** A person on a WebSocket of Bun. */
export class Connection implements Person {
  /** True from the end of the replay. */
  live = false;
  private drained: PromiseWithResolvers<void> | null = null;

  constructor(
    private readonly socket: ServerWebSocket<unknown>,
    private readonly topic: string,
    readonly session: string,
    readonly name: string,
  ) {}

  send(message: ToEditor): void | Promise<void> {
    const full = this.socket.send(JSON.stringify(message)) === -1;
    if (full) return (this.drained ??= Promise.withResolvers<void>()).promise;
  }

  follow(): void {
    this.live = true;
    this.socket.subscribe(this.topic);
  }

  close(reason: number): void {
    this.live = false;
    this.socket.close(reason);
  }

  /** The socket can take more, or it is gone. */
  onDrain(): void {
    this.drained?.resolve();
    this.drained = null;
  }
}
