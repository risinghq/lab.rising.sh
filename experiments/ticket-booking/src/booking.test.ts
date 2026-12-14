import { describe, expect, test } from "bun:test";
import { BookingService } from "./booking";
import { Scheduler } from "./clock";
import { AdmissionGate } from "./gate";
import { FakeProcessor, type ChargePlan } from "./processor";
import { Store } from "./store";

function rig(
  seats: string[],
  planFor: (key: string) => ChargePlan,
  opts = { holdTtl: 600, payGrace: 60, payTimeout: 5, payRetries: 1 },
) {
  const timers = new Scheduler();
  const store = new Store(() => timers.now, seats);
  const processor = new FakeProcessor(timers, planFor);
  const service = new BookingService({ store, processor, now: () => timers.now, timers, ...opts });
  return { timers, store, processor, service };
}

function gated(seats: string[], planFor: (key: string) => ChargePlan) {
  const timers = new Scheduler();
  const store = new Store(() => timers.now, seats);
  const processor = new FakeProcessor(timers, planFor);
  const g = new AdmissionGate({ rate: 1, cap: 1, passTtl: 660 }, () => timers.now);
  const service = new BookingService({
    store,
    processor,
    gate: g,
    now: () => timers.now,
    timers,
    holdTtl: 600,
    payGrace: 60,
    payTimeout: 5,
    payRetries: 0,
  });
  return { timers, store, processor, gate: g, service };
}

const succeeds: ChargePlan = { answers: [{ latency: 1, outcome: "succeeded" }] };

describe("booking", () => {
  test("two buyers racing for one seat get one hold, and one ticket between them", async () => {
    const { timers, store, service } = rig(["0"], () => succeeds);

    const [a, b] = [service.hold("fan_a", ["0"]), service.hold("fan_b", ["0"])];
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    const loser = a.ok ? b : a;
    const winner = a.ok ? a : b;
    expect(loser.conflicts).toEqual(["0"]);

    const paying = service.pay(winner.order!.id);
    await timers.run();
    expect(await paying).toBe("confirmed");
    expect(store.view()["0"]).toBe("sold");
    expect(service.hold("fan_b", ["0"]).ok).toBe(false);
    expect(store.doubleSoldSeats()).toEqual([]);
  });

  test("a malformed hold is refused before it can charge", () => {
    const { service } = rig(["0"], () => succeeds);
    for (const seats of [["0", "0"], []]) {
      const res = service.hold("fan_a", seats);
      expect(res.ok).toBe(false);
      expect(res.invalid).toBe(true);
      expect(service.viewSeats()["0"]).toBe("free");
    }
  });

  test("a hold of several seats takes all or none", () => {
    const { service } = rig(["0", "1"], () => succeeds);
    expect(service.hold("fan_a", ["0"]).ok).toBe(true);
    const res = service.hold("fan_b", ["0", "1"]);
    expect(res.ok).toBe(false);
    expect(res.conflicts).toEqual(["0"]);
    expect(service.viewSeats()["1"]).toBe("free");
  });

  test("the best free seat is the first unheld one, even before a sweep runs", async () => {
    const { timers, store, service } = rig(["0", "1"], () => succeeds, {
      holdTtl: 10,
      payGrace: 60,
      payTimeout: 5,
      payRetries: 0,
    });
    service.hold("fan_a", ["0"]);
    service.hold("fan_b", ["1"]);
    expect(store.bestFreeSeat()).toBeUndefined();

    await timers.run(11);
    expect(store.bestFreeSeat()).toBe("0");
  });

  test("a hold that lapses mid-payment refunds the late success and never sells twice", async () => {
    const { timers, store, processor, service } = rig(
      ["0", "1"],
      (key) =>
        key === "pay:o_0:1" ? { answers: [{ latency: 25, outcome: "succeeded" }] } : succeeds,
      { holdTtl: 10, payGrace: 30, payTimeout: 5, payRetries: 0 },
    );

    const a = service.hold("fan_a", ["0"]);
    const paying = service.pay(a.order!.id);

    await timers.run(12);
    const b = service.hold("fan_b", ["0"]);
    expect(b.ok).toBe(true);
    const payingB = service.pay(b.order!.id);
    await timers.run();
    expect(await payingB).toBe("confirmed");

    expect(await paying).toBe("paying");
    expect(store.order(a.order!.id)!.status).toBe("refunded");
    expect(processor.refunds).toBe(1);
    expect(store.order(b.order!.id)!.status).toBe("confirmed");
    expect(store.doubleSoldSeats()).toEqual([]);
  });

  test("a refund the processor drops is retried until it lands", async () => {
    const { timers, store, processor, service } = rig(
      ["0", "1"],
      (key) =>
        key === "pay:o_0:1"
          ? { answers: [{ latency: 25, outcome: "succeeded", extraDeliveries: 1 }] }
          : succeeds,
      { holdTtl: 10, payGrace: 30, payTimeout: 5, payRetries: 0 },
    );
    const realRefund = processor.refund.bind(processor);
    let refundCalls = 0;
    processor.refund = (paymentId) => {
      if (++refundCalls === 1) throw new Error("processor down");
      realRefund(paymentId);
    };

    const a = service.hold("fan_a", ["0"]);
    void service.pay(a.order!.id);
    await timers.run(12);
    const b = service.hold("fan_b", ["0"]);
    const payingB = service.pay(b.order!.id);
    await timers.run();

    expect(store.order(a.order!.id)!.status).toBe("refunded");
    expect(refundCalls).toBe(1);
    expect(store.owedRefunds()).toHaveLength(1);

    service.sweep();
    expect(refundCalls).toBe(2);
    expect(processor.refunds).toBe(1);
    expect(store.owedRefunds()).toHaveLength(0);
    expect(await payingB).toBe("confirmed");
    expect(store.doubleSoldSeats()).toEqual([]);
  });

  test("a late success on a lapsed seat still free confirms the sale", async () => {
    const { timers, store, service } = rig(
      ["0"],
      () => ({ answers: [{ latency: 20, outcome: "succeeded" }] }),
      { holdTtl: 10, payGrace: 30, payTimeout: 5, payRetries: 0 },
    );
    const a = service.hold("fan_a", ["0"]);
    service.pay(a.order!.id);
    await timers.run(15);
    expect(service.viewSeats()["0"]).toBe("free");

    await timers.run();
    expect(store.order(a.order!.id)!.status).toBe("confirmed");
    expect(store.view()["0"]).toBe("sold");
  });

  test("a duplicated processor callback is applied once", async () => {
    const { timers, store, processor, service } = rig(["0", "1"], () => ({
      answers: [{ latency: 1, outcome: "succeeded", extraDeliveries: 1 }],
    }));
    const a = service.hold("fan_a", ["0", "1"]);
    const paying = service.pay(a.order!.id);
    await timers.run();

    expect(await paying).toBe("confirmed");
    expect(processor.deliveries).toBe(2);
    expect(a.order!.succeededPayments).toBe(1);
    expect(store.seatsSold()).toBe(2);
    expect(store.doubleSoldSeats()).toEqual([]);
  });

  test("a charge that times out is retried on the same key and captured once", async () => {
    const { timers, processor, service } = rig(
      ["0"],
      () => ({ answers: [null, { latency: 0.5, outcome: "succeeded" }] }),
      { holdTtl: 600, payGrace: 60, payTimeout: 5, payRetries: 1 },
    );
    const a = service.hold("fan_a", ["0"]);
    const paying = service.pay(a.order!.id);
    await timers.run();

    expect(await paying).toBe("confirmed");
    expect(processor.chargeCalls).toBe(2);
    expect(a.order!.succeededPayments).toBe(1);
  });

  test("a charge whose response is lost still applies its late answer", async () => {
    const { timers, store, processor, service } = rig(
      ["0"],
      () => ({ answers: [{ latency: 1, outcome: "succeeded" }] }),
      { holdTtl: 600, payGrace: 60, payTimeout: 5, payRetries: 0 },
    );
    const realCharge = processor.charge.bind(processor);
    processor.charge = (key, amount) => {
      realCharge(key, amount);
      throw new Error("response lost");
    };

    const a = service.hold("fan_a", ["0"]);
    const paying = service.pay(a.order!.id);
    await timers.run();
    service.sweep();

    expect(await paying).toBe("confirmed");
    expect(store.view()["0"]).toBe("sold");
    expect(store.order(a.order!.id)!.succeededPayments).toBe(1);
  });

  test("an unpaid hold expires and the seat sells to someone else", async () => {
    const { timers, store, service } = rig(["0"], () => succeeds, {
      holdTtl: 10,
      payGrace: 60,
      payTimeout: 5,
      payRetries: 0,
    });
    const a = service.hold("fan_a", ["0"]);
    expect(service.viewSeats()["0"]).toBe("held");

    await timers.run(11);
    service.sweep();
    expect(store.order(a.order!.id)!.status).toBe("expired");
    expect(service.viewSeats()["0"]).toBe("free");

    const b = service.hold("fan_b", ["0"]);
    expect(b.ok).toBe(true);
    const paying = service.pay(b.order!.id);
    await timers.run();
    expect(await paying).toBe("confirmed");
    expect(store.doubleSoldSeats()).toEqual([]);
  });

  test("a declined order that outlives its hold cannot pay or charge again", async () => {
    const { timers, store, processor, service } = rig(
      ["0"],
      () => ({ answers: [{ latency: 1, outcome: "failed" }] }),
      { holdTtl: 10, payGrace: 60, payTimeout: 5, payRetries: 0 },
    );
    const a = service.hold("fan_a", ["0"]);
    const paying = service.pay(a.order!.id);
    await timers.run();
    expect(await paying).toBe("failed");
    expect(processor.chargeCalls).toBe(1);

    await timers.run(3700);
    service.sweep();
    expect(store.order(a.order!.id)!.status).toBe("expired");

    expect(await service.pay(a.order!.id)).toBe("expired");
    expect(processor.chargeCalls).toBe(1);
    expect(service.viewSeats()["0"]).toBe("free");
  });

  test("sweep expires each order at its own deadline whatever the insert order", async () => {
    const { timers, store, service } = rig(["0", "1", "2", "3"], () => ({ answers: [null, null] }), {
      holdTtl: 10,
      payGrace: 30,
      payTimeout: 5,
      payRetries: 0,
    });

    const deadlines = new Map<string, number>();
    const order = (fan: string, seat: string, pay: boolean) => {
      const res = service.hold(fan, [seat]);
      expect(res.ok).toBe(true);
      const id = res.order!.id;
      deadlines.set(id, pay ? res.expires! + 30 : res.expires!);
      if (pay) void service.pay(id);
      return id;
    };

    order("fan_a", "0", true);
    order("fan_b", "1", false);
    order("fan_c", "2", true);
    order("fan_d", "3", false);

    for (let t = 1; t <= 50; t++) {
      await timers.run(t);
      service.sweep();
      for (const [id, deadline] of deadlines) {
        expect(store.order(id)!.status === "expired").toBe(t >= deadline);
      }
    }
  });

  test("the gate bounds active bookings and makes the rest wait", async () => {
    const timers = new Scheduler();
    const gate = new AdmissionGate({ rate: 2, cap: 2, passTtl: 660 }, () => timers.now);
    expect(gate.admit("f1")).toBe(true);
    expect(gate.admit("f1")).toBe(true);
    expect(gate.admit("f2")).toBe(true);
    expect(gate.admit("f3")).toBe(false);

    gate.leave("f1");
    expect(gate.admit("f4")).toBe(false);
    await timers.run(0.5);
    expect(gate.admit("f4")).toBe(true);
    expect(gate.inside("f4")).toBe(true);
    expect(gate.inside("f1")).toBe(false);
  });

  test("a lapsed pass frees the slot", async () => {
    const timers = new Scheduler();
    const gate = new AdmissionGate({ rate: 10, cap: 1, passTtl: 30 }, () => timers.now);
    expect(gate.admit("f1")).toBe(true);
    expect(gate.admit("f2")).toBe(false);
    await timers.run(31);
    expect(gate.inside("f1")).toBe(false);
    expect(gate.admit("f2")).toBe(true);
  });

  test("the booking endpoints refuse a fan the gate has not admitted", async () => {
    const timers = new Scheduler();
    const store = new Store(() => timers.now, ["0"]);
    const processor = new FakeProcessor(timers, () => succeeds);
    const gate = new AdmissionGate({ rate: 1, cap: 1, passTtl: 660 }, () => timers.now);
    const service = new BookingService({
      store,
      processor,
      gate,
      now: () => timers.now,
      timers,
      holdTtl: 600,
      payGrace: 60,
      payTimeout: 5,
      payRetries: 0,
    });

    expect(gate.admit("f1")).toBe(true);
    expect(service.hold("f2", ["0"]).busy).toBe(true);
    const a = service.hold("f1", ["0"]);
    expect(a.ok).toBe(true);

    gate.leave("f1");
    expect(await service.pay(a.order!.id)).toBe("busy");
    expect(processor.chargeCalls).toBe(0);
    expect(store.order(a.order!.id)!.status).toBe("holding");
  });

  test("a finished booking releases the pass", async () => {
    const { timers, service } = gated(["0", "1"], () => succeeds);

    const a = service.hold("a", ["0"]);
    expect(a.ok).toBe(true);
    const paying = service.pay(a.order!.id);
    await timers.run();
    expect(await paying).toBe("confirmed");
    expect(service.hold("b", ["1"]).ok).toBe(true);
  });

  test("an abandoned booking releases the pass when the order expires", async () => {
    const { timers, service } = gated(["0", "1"], () => ({ answers: [null, null] }));

    const a = service.hold("a", ["0"]);
    expect(a.ok).toBe(true);
    expect(service.hold("b", ["1"]).busy).toBe(true);

    await timers.run(601);
    service.sweep();
    expect(service.hold("b", ["1"]).ok).toBe(true);
  });

  test("finishing one of a fan's orders keeps the pass for the others", async () => {
    const { timers, service } = gated(["0", "1", "2"], () => succeeds);

    const first = service.hold("a", ["0"]);
    const second = service.hold("a", ["1"]);
    const paying = service.pay(first.order!.id);
    await timers.run();
    expect(await paying).toBe("confirmed");

    expect(service.hold("c", ["2"]).busy).toBe(true);
    const payingSecond = service.pay(second.order!.id);
    await timers.run();
    expect(await payingSecond).toBe("confirmed");
  });

  test("a late callback on an expired order keeps the pass for the fan's live order", async () => {
    const { timers, store, service } = gated(["0", "1", "2"], () => ({
      answers: [{ latency: 700, outcome: "succeeded" }],
    }));

    const stale = service.hold("a", ["0"]);
    void service.pay(stale.order!.id);
    await timers.run(661);
    service.sweep();
    expect(store.order(stale.order!.id)!.status).toBe("expired");

    const live = service.hold("a", ["1"]);
    expect(live.ok).toBe(true);
    await timers.run(701);
    expect(store.order(stale.order!.id)!.status).toBe("refunded");

    expect(service.hold("c", ["2"]).busy).toBe(true);
    const paying = service.pay(live.order!.id);
    await timers.run(710);
    expect(await paying).toBe("paying");
  });

  test("a malformed hold takes no pass", () => {
    const { service } = gated(["0", "1"], () => succeeds);
    expect(service.hold("a", []).invalid).toBe(true);
    expect(service.hold("b", ["1"]).ok).toBe(true);
  });
});
