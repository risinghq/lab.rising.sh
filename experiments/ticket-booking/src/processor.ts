import type { Scheduler } from "./clock";

export type PaymentOutcome = "succeeded" | "failed";

export interface PaymentResult {
  paymentId: string;
  key: string;
  status: PaymentOutcome;
  amount: number;
}

export interface Answer {
  latency: number;
  outcome: PaymentOutcome;
  extraDeliveries?: number;
}

export interface ChargePlan {
  answers: (Answer | null)[];
}

export class FakeProcessor {
  private payments = new Map<
    string,
    { id: string; key: string; amount: number; plan: ChargePlan; calls: number }
  >();
  private nextId = 0;
  chargeCalls = 0;
  refunds = 0;
  deliveries = 0;
  onResult: (r: PaymentResult) => void = () => {};

  constructor(
    private timers: Scheduler,
    private planFor: (key: string) => ChargePlan,
  ) {}

  charge(key: string, amount: number): { paymentId: string } {
    this.chargeCalls++;
    let payment = this.payments.get(key);
    if (!payment) {
      payment = { id: `p_${this.nextId++}`, key, amount, plan: this.planFor(key), calls: 0 };
      this.payments.set(key, payment);
    }
    const answer = payment.plan.answers[Math.min(payment.calls, payment.plan.answers.length - 1)];
    payment.calls++;
    if (answer) {
      for (let i = 0; i <= (answer.extraDeliveries ?? 0); i++) {
        this.schedule(payment, answer, answer.latency + i * 0.05);
      }
    }
    return { paymentId: payment.id };
  }

  refund(paymentId: string): void {
    this.refunds++;
  }

  private schedule(
    p: { id: string; key: string; amount: number },
    answer: Answer,
    latency: number,
  ): void {
    this.timers.after(latency, () => {
      this.deliveries++;
      this.onResult({ paymentId: p.id, key: p.key, status: answer.outcome, amount: p.amount });
    });
  }
}
