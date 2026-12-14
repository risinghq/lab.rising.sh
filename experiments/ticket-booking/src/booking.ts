import type { Scheduler } from "./clock";
import type { AdmissionGate } from "./gate";
import type { FakeProcessor, PaymentResult } from "./processor";
import type { HoldResult, OrderStatus, SeatView, Store } from "./store";

export interface BookingOptions {
  store: Store;
  processor: FakeProcessor;
  now: () => number;
  timers: Scheduler;
  gate?: AdmissionGate;
  holdTtl: number;
  payGrace: number;
  payTimeout: number;
  payRetries: number;
}

export class BookingService {
  private nextOrder = 0;
  private waiting = new Map<string, (r: PaymentResult) => void>();
  private results = new Map<string, PaymentResult>();

  constructor(private o: BookingOptions) {
    o.processor.onResult = (r) => this.onPaymentResult(r);
  }

  viewSeats(): Record<string, SeatView> {
    return this.o.store.view();
  }

  hold(fanId: string, seatIds: string[]): HoldResult {
    if (!seatIds.length || new Set(seatIds).size !== seatIds.length) {
      return { ok: false, invalid: true };
    }
    if (this.o.gate && !this.o.gate.admit(fanId)) return { ok: false, busy: true };
    return this.o.store.holdSeats(`o_${this.nextOrder++}`, fanId, seatIds, this.o.holdTtl);
  }

  async pay(orderId: string): Promise<OrderStatus | "busy"> {
    const order = this.o.store.order(orderId);
    if (!order) throw new Error(`unknown order ${orderId}`);
    if (order.status !== "holding" && order.status !== "failed") return order.status;
    if (this.o.gate && !this.o.gate.inside(order.fanId)) return "busy";
    if (this.o.now() >= order.holdExpires) {
      this.release(orderId, "expired");
      return "expired";
    }

    const key = `pay:${orderId}:${++order.attempts}`;
    this.o.store.beginPayment(orderId, key, this.o.payGrace);
    for (let tries = 0; ; tries++) {
      try {
        this.o.processor.charge(key, order.seats.length * 100);
      } catch {}
      const result = await Promise.race([
        this.awaitResult(key),
        this.o.timers.sleep(this.o.payTimeout).then(() => null),
      ]);
      if (result || tries >= this.o.payRetries) break;
    }
    return this.o.store.order(orderId)!.status;
  }

  private onPaymentResult(r: PaymentResult): void {
    const { applied, refundOwed, orderId } = this.o.store.applyPayment(r.paymentId, r.key, r.status);
    if (!applied || !orderId) return;
    this.results.set(r.key, r);
    if (refundOwed) this.settleRefund(r.paymentId);
    this.releasePass(this.o.store.order(orderId)!.fanId);
    this.waiting.get(r.key)?.(r);
  }

  sweep(): number {
    const expired = this.o.store.sweep();
    for (const fanId of new Set(expired.map((o) => o.fanId))) this.releasePass(fanId);
    for (const paymentId of this.o.store.owedRefunds()) this.settleRefund(paymentId);
    return expired.length;
  }

  private release(orderId: string, status: "failed" | "expired" | "refunded"): void {
    this.o.store.release(orderId, status);
    this.releasePass(this.o.store.order(orderId)!.fanId);
  }

  private releasePass(fanId: string): void {
    if (!this.o.store.hasOpenOrder(fanId)) this.o.gate?.leave(fanId);
  }

  private settleRefund(paymentId: string): void {
    try {
      this.o.processor.refund(paymentId);
      this.o.store.refundSettled(paymentId);
    } catch {}
  }

  private awaitResult(key: string): Promise<PaymentResult> {
    const done = this.results.get(key);
    if (done) return Promise.resolve(done);
    return new Promise((resolve) => this.waiting.set(key, resolve));
  }
}
