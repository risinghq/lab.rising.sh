import type { Change } from "./change";
import { Editor } from "./editor";
import { Closed, type ToEditor, type ToServer } from "./messages";

export interface ClientOptions {
  /** Of one document, such as `http://localhost:3000/docs/7`. */
  url: string;
  name: string;
  /** What others changed in the text, for the screen. */
  onChange?: (change: Change) => void;
  /** The server will not take this editor back. Its text is still here. */
  onRefused?: (reason: number) => void;
}

/** The first wait is up to half a second, so that the editors of a dead server do not return at once. */
const FIRST_WAIT_MS = 500;
const LONGEST_WAIT_MS = 15_000;

/** Keeps an editor and the server up to date with each other, across lost connections. */
export class Client {
  private socket: WebSocket | null = null;
  /** True while edits go to the server as they are typed. */
  live = false;
  private failures = 0;
  private retry: Timer | undefined;

  constructor(
    readonly editor: Editor,
    private readonly options: ClientOptions,
  ) {}

  static async open(options: ClientOptions): Promise<Client> {
    const response = await fetch(options.url);
    if (!response.ok)
      throw new Error(`The document answered ${response.status}`);
    const { text, version } = await response.json();
    const client = new Client(
      Editor.open(crypto.randomUUID(), text, version),
      options,
    );
    client.connect();
    return client;
  }

  edit(change: Change): void {
    this.editor.edit(change);
    if (this.live) this.sendEdit(this.editor.next());
  }

  /** Tells the others where this person is. An edit tells it by itself. */
  moveCursor(at: number): void {
    // While an edit waits, the place is not one in the server's text yet.
    if (this.live && this.editor.saved)
      this.send({ cursor: { base: this.editor.state.version, at } });
  }

  connect(): void {
    if (this.socket) return;
    clearTimeout(this.retry);
    const socket = new WebSocket(
      `${this.options.url.replace(/^http/, "ws")}/live`,
    );
    this.socket = socket;
    const { session, version } = this.editor.state;
    socket.onopen = () =>
      this.send({ join: { session, name: this.options.name, from: version } });
    socket.onmessage = ({ data }) => {
      if (this.socket === socket) this.receive(JSON.parse(data));
    };
    socket.onclose = ({ code }) => {
      if (this.socket === socket) this.onClose(code);
    };
  }

  /** Goes offline. Edits are kept, and `connect` sends them. */
  disconnect(): void {
    clearTimeout(this.retry);
    const { socket } = this;
    this.socket = null;
    this.live = false;
    socket?.close();
  }

  private receive(message: ToEditor) {
    const change = this.editor.receive(message);
    if (!change) return this.socket?.close(Closed.again);
    if (change.length) this.options.onChange?.(change);
    if (message.live) {
      this.live = true;
      this.failures = 0;
      this.sendEdit(this.editor.nextAfterReplay());
    } else if (this.live) this.sendEdit(this.editor.next());
  }

  private onClose(code: number) {
    this.live = false;
    this.socket = null;
    if (code > Closed.again) return this.options.onRefused?.(code);
    const wait = Math.min(
      FIRST_WAIT_MS * 2 ** this.failures++,
      LONGEST_WAIT_MS,
    );
    this.retry = setTimeout(() => this.connect(), Math.random() * wait);
  }

  private sendEdit(edit: { base: number; change: Change } | null) {
    if (edit) this.send({ edit });
  }

  private send(message: ToServer) {
    this.socket?.send(JSON.stringify(message));
  }
}
