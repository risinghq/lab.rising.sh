import { TERMS, type SpeechTokenReply } from "../../shared/speech.ts";
import workletUrl from "./pcm.worklet.js?url&no-inline";

const SOCKET = "wss://api.elevenlabs.io/v1/speech-to-text/realtime";
const TOKEN_TIMEOUT_MS = 5000;
/** How long the last words may take after the voice stops. */
const LAST_WORDS_MS = 2500;
/** A phrase that ended on its own can arrive just before the one we asked for. */
const QUIET_MS = 250;

interface Heard {
  message_type: string;
  text?: string;
}

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

/** Turns a voice into words while it speaks. */
export class LiveWords {
  #socket?: WebSocket;
  #waiting: string[] = [];
  #done: string[] = [];
  #partial = "";
  #failed = false;
  #settle?: () => void;
  #timer?: ReturnType<typeof setTimeout>;
  #onWords: (words: string) => void;

  constructor(context: AudioContext, source: AudioNode, onWords: (words: string) => void) {
    this.#onWords = onWords;
    this.#listen(context, source).catch(() => this.#fail());
    this.#connect().catch(() => this.#fail());
  }

  /** Every word, or undefined when the connection failed. Call it once, at the end. */
  async finish(): Promise<string | undefined> {
    if (!this.#failed) {
      await new Promise<void>((resolve) => {
        this.#settle = resolve;
        this.#settleIn(LAST_WORDS_MS);
        this.#send("", true);
      });
    }
    const reached = this.#socket?.readyState === WebSocket.OPEN && this.#waiting.length === 0;
    this.close();
    return this.#failed || !reached ? undefined : this.#words;
  }

  close(): void {
    clearTimeout(this.#timer);
    this.#onWords = () => {};
    this.#socket?.close();
  }

  get #words(): string {
    return [...this.#done, this.#partial].filter(Boolean).join(" ");
  }

  async #listen(context: AudioContext, source: AudioNode) {
    await context.audioWorklet.addModule(workletUrl);
    const pcm = new AudioWorkletNode(context, "pcm", { numberOfOutputs: 0 });
    pcm.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) =>
      this.#send(base64(new Uint8Array(data)), false);
    source.connect(pcm);
  }

  async #connect() {
    const signal = AbortSignal.timeout(TOKEN_TIMEOUT_MS);
    const response = await fetch("/api/speech-token", { method: "POST", signal });
    if (!response.ok) return this.#fail();
    const { token } = (await response.json()) as SpeechTokenReply;
    const query = new URLSearchParams({
      token,
      model_id: "scribe_v3_live",
      audio_format: "pcm_16000",
      language_code: "en",
      commit_strategy: "vad",
    });
    for (const term of TERMS) query.append("keyterms", term);
    const socket = new WebSocket(`${SOCKET}?${query}`);
    socket.addEventListener("open", () => {
      for (const message of this.#waiting.splice(0)) socket.send(message);
    });
    socket.addEventListener("message", ({ data }) => this.#hear(JSON.parse(data) as Heard));
    socket.addEventListener("close", () => this.#fail());
    this.#socket = socket;
  }

  #send(audio: string, commit: boolean) {
    if (this.#failed) return;
    const message = JSON.stringify({
      message_type: "input_audio_chunk",
      audio_base_64: audio,
      sample_rate: 16_000,
      commit,
    });
    if (this.#socket?.readyState === WebSocket.OPEN) this.#socket.send(message);
    else this.#waiting.push(message);
  }

  #hear({ message_type, text = "" }: Heard) {
    if (message_type === "partial_transcript") {
      this.#partial = text.trim();
      if (this.#settle) this.#settleIn(LAST_WORDS_MS);
    } else if (message_type === "committed_transcript") {
      this.#done.push(text.trim());
      this.#partial = "";
      if (this.#settle) this.#settleIn(QUIET_MS);
    } else if (message_type !== "session_started") {
      // At the end this only says that no sound was left to write down.
      if (this.#settle) this.#settleIn(QUIET_MS);
      else console.warn("Live words:", message_type);
      return;
    }
    this.#onWords(this.#words);
  }

  #settleIn(ms: number) {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#settle?.(), ms);
  }

  #fail() {
    this.#failed = true;
    this.#settle?.();
  }
}
