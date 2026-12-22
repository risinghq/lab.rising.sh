import { LONGEST_SPEECH, type SpeechReply } from "../../shared/speech.ts";
import { LiveWords } from "./live-words.ts";

const BITS_PER_SECOND = 32_000;
const TIMEOUT_MS = 40_000;

/** Gets the seconds so far and how loud the voice is, from 0 to 1. */
type OnTick = (seconds: number, level: number) => void;

/** One recording from the microphone, which it lets go of at the end. */
export class Recording {
  static get supported(): boolean {
    return "MediaRecorder" in globalThis && !!navigator.mediaDevices;
  }

  /** Settles when the recording stops. */
  readonly audio: Promise<Blob>;
  /** The words heard live. They need no `transcribe` when they arrive. */
  readonly live: LiveWords;
  #recorder: MediaRecorder;

  static async start(onTick: OnTick, onWords: (words: string) => void): Promise<Recording> {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    return new Recording(stream, onTick, onWords);
  }

  private constructor(stream: MediaStream, onTick: OnTick, onWords: (words: string) => void) {
    this.#recorder = new MediaRecorder(stream, { audioBitsPerSecond: BITS_PER_SECOND });
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    const source = context.createMediaStreamSource(stream);
    source.connect(analyser);
    this.live = new LiveWords(context, source, onWords);
    const samples = new Float32Array(analyser.fftSize);
    const started = performance.now();

    const timer = setInterval(() => {
      const seconds = (performance.now() - started) / 1000;
      analyser.getFloatTimeDomainData(samples);
      const loudness = Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
      onTick(seconds, Math.min(1, loudness * 6));
      if (seconds >= LONGEST_SPEECH) this.stop();
    }, 100);

    this.audio = new Promise((resolve) => {
      const parts: Blob[] = [];
      this.#recorder.addEventListener("dataavailable", ({ data }) => parts.push(data));
      this.#recorder.addEventListener("stop", () => {
        clearInterval(timer);
        for (const track of stream.getTracks()) track.stop();
        void context.close();
        resolve(new Blob(parts, { type: this.#recorder.mimeType }));
      });
    });
    this.#recorder.start();
  }

  stop(): void {
    if (this.#recorder.state !== "inactive") this.#recorder.stop();
  }
}

/** The words of a recording, or undefined when no answer came. */
export async function transcribe(audio: Blob): Promise<string | undefined> {
  try {
    const response = await fetch("/api/transcribe", {
      method: "POST",
      headers: { "content-type": audio.type },
      body: audio,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return undefined;
    return ((await response.json()) as SpeechReply).text;
  } catch {
    return undefined;
  }
}
