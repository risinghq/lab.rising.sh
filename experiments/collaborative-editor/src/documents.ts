import type { DocumentStore } from "./store";
import { LiveDocument } from "./live-document";
import { LogWriter } from "./log-writer";
import type { ToEditor } from "./messages";

export interface DocumentsOptions {
  store: DocumentStore;
  snapshotEvery: number;
  /** How long news waits, so that one message carries more of it. */
  tickMs: number;
  publish: (id: number, message: ToEditor) => void;
}

/** The documents that people have open on this server. */
export class Documents {
  private readonly open = new Map<number, Promise<LiveDocument | null>>();
  private readonly withNews = new Set<LiveDocument>();
  private readonly writer: LogWriter;

  constructor(private readonly options: DocumentsOptions) {
    this.writer = new LogWriter(options.store);
    if (options.tickMs) setInterval(() => this.publish(), options.tickMs);
  }

  find(id: number): Promise<LiveDocument | null> {
    const known = this.open.get(id);
    if (known) return known;
    const found = this.load(id);
    this.open.set(id, found);
    const forget = () => this.open.delete(id);
    found.then((document) => document ?? forget(), forget);
    return found;
  }

  /** Sends everyone away to find the document at its new place. */
  async close(id: number): Promise<void> {
    (await this.open.get(id))?.lost();
  }

  private async load(id: number): Promise<LiveDocument | null> {
    const { store, snapshotEvery, tickMs, publish } = this.options;
    const latest = await store.latest(id);
    if (!latest) return null;
    const document: LiveDocument = new LiveDocument({
      id,
      latest,
      store,
      writer: this.writer,
      snapshotEvery,
      publish: (message) => publish(id, message),
      onNews: () => (tickMs ? this.withNews.add(document) : document.publish()),
      onEnd: () => {
        this.open.delete(id);
        this.withNews.delete(document);
      },
    });
    return document;
  }

  private publish() {
    for (const document of this.withNews) document.publish();
    this.withNews.clear();
  }
}
