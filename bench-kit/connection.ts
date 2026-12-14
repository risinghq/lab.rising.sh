import type { Socket } from "bun";

const END_OF_HEADERS = Buffer.from("\r\n\r\n");
/**
 * Bun closes a connection that has asked for nothing 12 seconds after it opened,
 * even with no idle timeout. A million connections take longer than that to open.
 */
const FIRST_REQUEST = Buffer.from("GET / HTTP/1.1\r\nHost: site\r\n\r\n");

/**
 * One keep-alive HTTP connection that carries one request at a time. It reads
 * only the status and the length, so the load costs less than the server.
 */
export class Connection {
  private socket!: Socket;
  private status = 0;
  private bodyLeft = 0;
  private done: ((status: number) => void) | null = null;
  private closed = false;

  static async open(hostname: string, port: number): Promise<Connection> {
    const connection = new Connection();
    connection.socket = await Bun.connect({
      hostname,
      port,
      socket: {
        data: (_, data) => connection.read(data),
        close: () => connection.close(),
        error: () => connection.close(),
      },
    });
    await new Promise((resolve) => connection.send(FIRST_REQUEST, resolve));
    return connection;
  }

  /** Calls `done` with the status, or with 0 when the connection was lost. */
  send(request: Buffer, done: (status: number) => void): void {
    if (this.closed) return done(0);
    this.done = done;
    this.socket.write(request);
  }

  private read(data: Buffer): void {
    let bodyBytes = data.length;
    if (this.status === 0) {
      const end = data.indexOf(END_OF_HEADERS);
      if (end < 0) throw new Error("The headers did not arrive in one piece");
      const headers = data.toString("latin1", 0, end);
      this.status = Number(headers.slice(9, 12));
      this.bodyLeft = Number(/content-length: (\d+)/i.exec(headers)?.[1] ?? 0);
      bodyBytes -= end + END_OF_HEADERS.length;
    }
    this.bodyLeft -= bodyBytes;
    if (this.bodyLeft <= 0) this.finish(this.status);
  }

  private close(): void {
    this.closed = true;
    this.finish(0);
  }

  private finish(status: number): void {
    const { done } = this;
    this.done = null;
    this.status = 0;
    done?.(status);
  }
}
