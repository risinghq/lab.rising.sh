const RATE = 16_000;
const CHUNK = RATE / 20;

/** Posts what the microphone hears as 16-bit sound at 16 kHz, 50 ms at a time. */
class Pcm extends AudioWorkletProcessor {
  #chunk = new Int16Array(CHUNK);
  #length = 0;
  #sum = 0;
  #count = 0;
  #phase = 0;

  process([[channel]]) {
    for (const sample of channel ?? []) {
      this.#sum += sample;
      this.#count += 1;
      this.#phase += RATE;
      if (this.#phase < sampleRate) continue;
      this.#phase -= sampleRate;
      this.#push(this.#sum / this.#count);
      this.#sum = this.#count = 0;
    }
    return true;
  }

  #push(sample) {
    this.#chunk[this.#length++] = Math.max(-1, Math.min(1, sample)) * 0x7fff;
    if (this.#length < CHUNK) return;
    this.port.postMessage(this.#chunk.buffer, [this.#chunk.buffer]);
    this.#chunk = new Int16Array(CHUNK);
    this.#length = 0;
  }
}
registerProcessor("pcm", Pcm);
