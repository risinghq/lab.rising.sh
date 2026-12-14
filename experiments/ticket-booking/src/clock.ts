export class Scheduler {
  now = 0;
  private seq = 0;
  private heap: { t: number; seq: number; fn: () => void }[] = [];

  after(delay: number, fn: () => void): void {
    const h = this.heap;
    h.push({ t: this.now + delay, seq: this.seq++, fn });
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (h[p]!.t < h[i]!.t || (h[p]!.t === h[i]!.t && h[p]!.seq < h[i]!.seq)) break;
      [h[p], h[i]] = [h[i]!, h[p]!];
      i = p;
    }
  }

  sleep(delay: number): Promise<void> {
    return new Promise((resolve) => this.after(delay, resolve));
  }

  async run(until = Infinity): Promise<void> {
    const drain = () => new Promise<void>((resolve) => setImmediate(resolve));
    for (;;) {
      const top = this.heap[0];
      if (top && top.t <= until) {
        this.pop();
        this.now = Math.max(this.now, top.t);
        top.fn();
        await drain();
        continue;
      }
      await drain();
      if (!this.heap[0] || this.heap[0]!.t > until) {
        if (until !== Infinity) this.now = Math.max(this.now, until);
        return;
      }
    }
  }

  private pop(): void {
    const h = this.heap;
    const last = h.pop()!;
    if (!h.length) return;
    h[0] = last;
    let i = 0;
    for (;;) {
      let s = i;
      const l = 2 * i + 1;
      const r = l + 1;
      if (l < h.length && (h[l]!.t < h[s]!.t || (h[l]!.t === h[s]!.t && h[l]!.seq < h[s]!.seq))) s = l;
      if (r < h.length && (h[r]!.t < h[s]!.t || (h[r]!.t === h[s]!.t && h[r]!.seq < h[s]!.seq))) s = r;
      if (s === i) break;
      [h[s], h[i]] = [h[i]!, h[s]!];
      i = s;
    }
  }
}
