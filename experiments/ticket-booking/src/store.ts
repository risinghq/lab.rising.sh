export type SeatView = "free" | "held" | "sold";

interface Seat {
  state: SeatView;
  orderId?: string;
  expires?: number;
}

export type OrderStatus =
  | "holding"
  | "paying"
  | "confirmed"
  | "failed"
  | "expired"
  | "refunded";

const OPEN: OrderStatus[] = ["holding", "paying", "failed"];

export interface Order {
  id: string;
  fanId: string;
  seats: string[];
  status: OrderStatus;
  holdExpires: number;
  payDeadline?: number;
  attempts: number;
  succeededPayments: number;
}

export interface HoldResult {
  ok: boolean;
  order?: Order;
  conflicts?: string[];
  expires?: number;
  invalid?: boolean;
  busy?: boolean;
}

export class Store {
  private seats = new Map<string, Seat>();
  private orders = new Map<string, Order>();
  private ordersByFan = new Map<string, string[]>();
  private byKey = new Map<string, string>();
  private seenCallbacks = new Set<string>();
  private refundsOwed = new Set<string>();
  private soldCounts = new Map<string, number>();
  returnsToSale = 0;

  constructor(
    private now: () => number,
    seats: string[],
  ) {
    for (const id of seats) this.seats.set(id, { state: "free" });
  }

  holdSeats(orderId: string, fanId: string, seatIds: string[], ttl: number): HoldResult {
    const now = this.now();
    const conflicts = seatIds.filter((id) => {
      const seat = this.seats.get(id);
      if (seat?.state === "held" && seat.expires! <= now) this.setFree(id);
      return !this.isFree(this.seats.get(id), now);
    });
    if (conflicts.length) return { ok: false, conflicts };

    const expires = now + ttl;
    for (const id of seatIds) {
      const seat = this.seats.get(id)!;
      seat.state = "held";
      seat.orderId = orderId;
      seat.expires = expires;
    }
    const order: Order = {
      id: orderId,
      fanId,
      seats: [...seatIds],
      status: "holding",
      holdExpires: expires,
      attempts: 0,
      succeededPayments: 0,
    };
    this.orders.set(orderId, order);
    this.ordersByFan.set(fanId, [...(this.ordersByFan.get(fanId) ?? []), orderId]);
    return { ok: true, order, expires };
  }

  private isFree(seat: Seat | undefined, now: number): boolean {
    if (!seat) return false;
    return seat.state === "free" || (seat.state === "held" && seat.expires! <= now);
  }

  view(): Record<string, SeatView> {
    const now = this.now();
    const out: Record<string, SeatView> = {};
    for (const [id, seat] of this.seats) out[id] = this.isFree(seat, now) ? "free" : seat.state;
    return out;
  }

  bestFreeSeat(): string | undefined {
    const now = this.now();
    for (const [id, seat] of this.seats) {
      if (this.isFree(seat, now)) return id;
    }
    return undefined;
  }

  order(id: string): Order | undefined {
    return this.orders.get(id);
  }

  allOrders(): Order[] {
    return [...this.orders.values()];
  }

  hasOpenOrder(fanId: string): boolean {
    return (this.ordersByFan.get(fanId) ?? []).some((id) =>
      OPEN.includes(this.orders.get(id)!.status),
    );
  }

  orderByKey(key: string): Order | undefined {
    const id = this.byKey.get(key);
    return id ? this.orders.get(id) : undefined;
  }

  beginPayment(orderId: string, key: string, grace: number): void {
    const order = this.orders.get(orderId)!;
    order.status = "paying";
    order.payDeadline = Math.max(order.holdExpires, this.now()) + grace;
    this.byKey.set(key, orderId);
  }

  confirmSeats(orderId: string): "confirmed" | "conflict" {
    const order = this.orders.get(orderId)!;
    const now = this.now();
    for (const id of order.seats) {
      const seat = this.seats.get(id)!;
      if (seat.state === "held" && seat.expires! <= now && seat.orderId !== orderId) {
        this.setFree(id);
      }
      const ours =
        (seat.state === "held" && seat.orderId === orderId) ||
        (seat.state === "sold" && seat.orderId === orderId);
      if (!ours && seat.state !== "free") return "conflict";
    }
    for (const id of order.seats) {
      const seat = this.seats.get(id)!;
      seat.state = "sold";
      seat.orderId = orderId;
      seat.expires = undefined;
      this.soldCounts.set(id, (this.soldCounts.get(id) ?? 0) + 1);
    }
    order.status = "confirmed";
    return "confirmed";
  }

  release(orderId: string, status: "failed" | "expired" | "refunded"): void {
    const order = this.orders.get(orderId)!;
    for (const id of order.seats) {
      const seat = this.seats.get(id);
      if (seat && seat.state === "held" && seat.orderId === orderId) this.setFree(id);
    }
    order.status = status;
  }

  private setFree(id: string): void {
    const seat = this.seats.get(id)!;
    if (seat.state === "held") this.returnsToSale++;
    seat.state = "free";
    seat.orderId = undefined;
    seat.expires = undefined;
  }

  applyPayment(
    paymentId: string,
    key: string,
    status: "succeeded" | "failed",
  ): { applied: boolean; refundOwed: boolean; orderId?: string } {
    const order = this.orderByKey(key);
    if (!order) return { applied: false, refundOwed: false };
    if (this.seenCallbacks.has(paymentId)) {
      return { applied: false, refundOwed: false, orderId: order.id };
    }
    this.seenCallbacks.add(paymentId);
    if (status === "succeeded") order.succeededPayments++;

    let refundOwed = false;
    if (order.status === "paying") {
      if (status === "succeeded") {
        if (this.confirmSeats(order.id) !== "confirmed") {
          refundOwed = true;
          this.release(order.id, "refunded");
        }
      } else {
        order.status = "failed";
      }
    } else if (status === "succeeded") {
      refundOwed = true;
      if (order.status !== "confirmed") order.status = "refunded";
    }
    if (refundOwed) this.refundsOwed.add(paymentId);
    return { applied: true, refundOwed, orderId: order.id };
  }

  owedRefunds(): string[] {
    return [...this.refundsOwed];
  }

  refundSettled(paymentId: string): void {
    this.refundsOwed.delete(paymentId);
  }

  sweep(): Order[] {
    const now = this.now();
    for (const [id, seat] of this.seats) {
      if (seat.state === "held" && seat.expires! <= now) this.setFree(id);
    }
    const expired: Order[] = [];
    for (const order of this.orders.values()) {
      const deadline =
        order.status === "paying" ? order.payDeadline!
        : order.status === "holding" || order.status === "failed" ? order.holdExpires
        : null;
      if (deadline !== null && deadline <= now) {
        this.release(order.id, "expired");
        expired.push(order);
      }
    }
    return expired;
  }

  doubleSoldSeats(): string[] {
    return [...this.soldCounts.entries()].filter(([, n]) => n > 1).map(([id]) => id);
  }

  seatsSold(): number {
    let n = 0;
    for (const seat of this.seats.values()) if (seat.state === "sold") n++;
    return n;
  }

  counts(): {
    holding: number;
    paying: number;
    confirmed: number;
    expired: number;
    failed: number;
    refunded: number;
  } {
    const c = { holding: 0, paying: 0, confirmed: 0, expired: 0, failed: 0, refunded: 0 };
    for (const o of this.orders.values()) c[o.status]++;
    return c;
  }
}
