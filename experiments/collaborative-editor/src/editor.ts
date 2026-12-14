import { apply, type Change, compose, move, transform } from "./change";
import { Cursors } from "./cursors";
import type { ToEditor } from "./messages";

/** Everything an editor needs to go on later, for the browser's storage. */
export interface EditorState {
  /** Names this editor in the log. A tab keeps it when it reconnects. */
  session: string;
  text: string;
  /** The last version of the server that `text` includes. */
  version: number;
  /** The one change that was sent and is not in the log yet, as far as this editor knows. */
  sent: Change | null;
  /** All that was typed after it, as one change. */
  unsent: Change;
}

/**
 * One person's copy of a document. It knows nothing of the network.
 *
 * At most one change is on its way. The server moves that one past what others
 * did, and this class does the same to its own copy, so the two always agree.
 */
export class Editor {
  /** The others, as places in this editor's text. */
  readonly cursors = new Cursors();

  constructor(readonly state: EditorState) {}

  static open(session: string, text: string, version: number): Editor {
    return new Editor({ session, text, version, sent: null, unsent: [] });
  }

  get text(): string {
    return this.state.text;
  }

  /** True when the server has all that was typed here. */
  get saved(): boolean {
    return !this.state.sent && this.state.unsent.length === 0;
  }

  edit(change: Change): void {
    this.state.text = apply(this.state.text, change);
    this.state.unsent = compose(this.state.unsent, change);
    this.cursors.pass(change);
  }

  /** The next change to send, or null while one is on its way or nothing was typed. */
  next(): { base: number; change: Change } | null {
    const { state } = this;
    if (state.sent || state.unsent.length === 0) return null;
    state.sent = state.unsent;
    state.unsent = [];
    return { base: state.version, change: state.sent };
  }

  /** What to send after a replay. The replay would have had `sent` if it was stored. */
  nextAfterReplay(): { base: number; change: Change } | null {
    const { sent, version } = this.state;
    return sent ? { base: version, change: sent } : this.next();
  }

  /**
   * Takes what the server sent, and returns what it changed in this editor's
   * text. Returns null when a version is missing, and then the editor has to
   * join again.
   */
  receive({ after, steps, cursors }: ToEditor): Change | null {
    if (after !== this.state.version) return null;
    let shown: Change = [];
    for (const [version, session, change] of steps) {
      if (session === this.state.session) this.state.sent = null;
      else shown = compose(shown, this.takeFromOther(change, session));
      this.state.version = version;
    }
    this.state.text = apply(this.state.text, shown);
    for (const { session, at } of cursors) {
      if (session === this.state.session) continue;
      if (at === null) this.cursors.remove(session);
      else this.cursors.set(session, this.placeHere(at));
    }
    return shown;
  }

  /** The log has `change` before anything that waits here, so its text goes first. */
  private takeFromOther(change: Change, session: string | null): Change {
    const { state } = this;
    const sent = state.sent ?? [];
    const pastSent = transform(change, sent, true);
    if (state.sent) state.sent = transform(sent, change, false);
    const shown = transform(pastSent, state.unsent, true);
    state.unsent = transform(state.unsent, pastSent, false);
    this.cursors.pass(shown, session ?? undefined);
    return shown;
  }

  /** A place in the server's text, as a place in the text here. */
  private placeHere(position: number): number {
    return move(move(position, this.state.sent ?? []), this.state.unsent);
  }
}
