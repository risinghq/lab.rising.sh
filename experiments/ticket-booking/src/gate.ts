export class AdmissionGate {
  private tokens: number;
  private last: number;
  private fans = new Map<string, number>();
  peakActive = 0;

  constructor(
    private cfg: { rate: number; cap: number; passTtl: number },
    private now: () => number,
  ) {
    this.tokens = Math.min(cfg.rate, cfg.cap);
    this.last = now();
  }

  get active(): number {
    this.prune();
    return this.fans.size;
  }

  inside(fanId: string): boolean {
    this.prune();
    return this.fans.has(fanId);
  }

  admit(fanId: string): boolean {
    this.prune();
    this.refill();
    if (!this.fans.has(fanId)) {
      if (this.fans.size >= this.cfg.cap || this.tokens < 1) return false;
      this.tokens--;
      this.peakActive = Math.max(this.peakActive, this.fans.size + 1);
    }
    this.fans.set(fanId, this.now() + this.cfg.passTtl);
    return true;
  }

  leave(fanId: string): void {
    this.fans.delete(fanId);
  }

  private prune(): void {
    const now = this.now();
    for (const [id, expires] of this.fans) {
      if (expires <= now) this.fans.delete(id);
    }
  }

  private refill(): void {
    const now = this.now();
    this.tokens = Math.min(this.cfg.rate, this.tokens + (now - this.last) * this.cfg.rate);
    this.last = now;
  }
}
