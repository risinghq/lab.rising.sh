import { type FromApp, type Message, PAGE, RESTART, type ToApp } from "./protocol";
import { Timeline } from "./timeline";

export interface PhoneOptions {
  person: number;
  /** Servers, as HOST:PORT. Each connection goes to one of them by chance. */
  servers: string[];
  /** The first wait after a lost connection is a random time up to this. It doubles with each failure. */
  waitUpToMs: number;
  onMessage?: (message: Message) => void;
  onNewest?: () => void;
  onLost?: () => void;
  onReceipts?: (people: number) => void;
}

interface Unsent {
  conversation: number;
  text: string;
  isSent: (number: number) => void;
}

const LONGEST_WAIT_MS = 120_000;
/** Two servers may pass on two messages in the wrong order. Most gaps close by themselves. */
const GAP_WAIT_MS = 200;

/** The part of the app that talks to the server. */
export class Phone {
  private socket?: WebSocket;
  private failures = 0;
  private isOff = false;
  /** Messages that came as the answer to a question, not by themselves. */
  asked = 0;
  readonly conversations = new Map<number, Timeline>();
  private readonly unsent = new Map<string, Unsent>();
  private readonly asking = new Set<number>();

  constructor(private readonly options: PhoneOptions) {}

  connect(): void {
    if (this.isOff) return;
    const socket = new WebSocket(`ws://${this.server()}/connect?person=${this.options.person}`);
    this.socket = socket;
    socket.onopen = () => {
      for (const [id, message] of this.unsent) this.write(sending(id, message));
    };
    socket.onmessage = ({ data }) => this.hear(JSON.parse(data));
    socket.onclose = ({ code }) => this.comeBack(code);
  }

  /** Resolves when the server has stored the message. Until then it stays in the phone. */
  send(conversation: number, text: string): Promise<number> {
    return new Promise((isSent) => {
      const id = crypto.randomUUID();
      const message = { conversation, text, isSent };
      this.unsent.set(id, message);
      this.write(sending(id, message));
    });
  }

  read(conversation: number, number: number): void {
    this.write({ read: [conversation, number] });
  }

  turnOff(): void {
    this.isOff = true;
    this.socket?.close();
  }

  private comeBack(code: number): void {
    if (this.isOff) return;
    this.options.onLost?.();
    if (code === RESTART) return this.connect();
    const upTo = Math.min(LONGEST_WAIT_MS, this.options.waitUpToMs * 2 ** this.failures++);
    setTimeout(() => this.connect(), Math.random() * upTo);
  }

  private write(text: FromApp): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(text));
  }

  private hear(said: ToApp): void {
    if ("message" in said) this.show(said.message);
    else if ("newest" in said) {
      this.failures = 0;
      for (const [conversation, number] of said.newest) this.knows(conversation, number);
      this.options.onNewest?.();
    } else if ("sent" in said) {
      const { id, number } = said.sent;
      const message = this.unsent.get(id);
      if (!message) return;
      this.unsent.delete(id);
      this.knows(message.conversation, number, GAP_WAIT_MS);
      message.isSent(number);
    } else if ("read" in said) this.options.onReceipts?.(said.read.people.length);
    else this.unsent.delete(said.refused.id);
  }

  private show(message: Message): void {
    const { conversation, number } = message;
    // Older messages of a conversation that is new here are read when somebody opens it.
    if (!this.conversations.has(conversation)) {
      this.conversations.set(conversation, new Timeline(number - 1));
    }
    const timeline = this.conversations.get(conversation)!;
    for (const shown of timeline.add(message)) this.options.onMessage?.(shown);
    if (timeline.hasGap) this.fill(conversation, GAP_WAIT_MS);
  }

  private knows(conversation: number, number: number, waitMs = 0): void {
    const timeline = this.conversations.get(conversation);
    if (!timeline) this.conversations.set(conversation, new Timeline(number));
    else {
      timeline.knows(number);
      if (timeline.hasGap) this.fill(conversation, waitMs);
    }
  }

  /** Asks for the messages after the last one, page by page, until nothing is missing. */
  private async fill(conversation: number, waitMs: number): Promise<void> {
    if (this.asking.has(conversation)) return;
    this.asking.add(conversation);
    const timeline = this.conversations.get(conversation)!;
    if (waitMs) await Bun.sleep(waitMs);
    while (timeline.hasGap && !this.isOff) {
      const page = await this.after(conversation, timeline.last).catch(() => []);
      this.asked += page.length;
      for (const message of page) this.show(message);
      if (page.length < PAGE && timeline.hasGap) await Bun.sleep(1000);
    }
    this.asking.delete(conversation);
  }

  private async after(conversation: number, number: number): Promise<Message[]> {
    const path = `conversations/${conversation}/messages?after=${number}`;
    const answer = await fetch(`http://${this.server()}/${path}&person=${this.options.person}`);
    return (await answer.json()) as Message[];
  }

  private server(): string {
    const { servers } = this.options;
    return servers[Math.floor(Math.random() * servers.length)]!;
  }
}

const sending = (id: string, { conversation, text }: Unsent): FromApp => ({
  send: { conversation, text, id },
});
