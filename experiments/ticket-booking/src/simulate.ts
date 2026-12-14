import { BookingService } from "./booking";
import { Scheduler } from "./clock";
import { AdmissionGate } from "./gate";
import { FakeProcessor, type ChargePlan } from "./processor";
import { Store, type OrderStatus } from "./store";

const SEATS = 5000;
const FANS = 50000;
const ARRIVAL_SECONDS = 60;
const ADMIT_RATE = 300;
const ADMIT_CAP = 400;
const HOLD_TTL = 60;
const PAY_GRACE = 45;
const END = 400;
const TICK = 2;

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(20261212);

const timers = new Scheduler();
const store = new Store(
  () => timers.now,
  Array.from({ length: SEATS }, (_, i) => String(i)),
);
const plans = new Map<string, ChargePlan>();
const processor = new FakeProcessor(timers, (key) => {
  let plan = plans.get(key);
  if (!plan) {
    const r = rng();
    if (r < 0.03) {
      plan = { answers: [null, null] };
    } else if (r < 0.05) {
      plan = { answers: [{ latency: 95, outcome: "succeeded" }, null] };
    } else {
      const outcome = rng() < 0.05 ? "failed" : "succeeded";
      plan = {
        answers: [
          { latency: 0.5 + rng() * 2.5, outcome, extraDeliveries: rng() < 0.08 ? 1 : 0 },
          { latency: 0.5, outcome },
        ],
      };
    }
    plans.set(key, plan);
  }
  return plan;
});
const gate = new AdmissionGate(
  { rate: ADMIT_RATE, cap: ADMIT_CAP, passTtl: HOLD_TTL + PAY_GRACE },
  () => timers.now,
);
const service = new BookingService({
  store,
  processor,
  gate,
  now: () => timers.now,
  timers,
  holdTtl: HOLD_TTL,
  payGrace: PAY_GRACE,
  payTimeout: 5,
  payRetries: 1,
});

const queue: { id: string; arriveAt: number }[] = [];
let arrived = 0;

const waits: number[] = [];
const outcomes = { gaveUp: 0, soldOut: 0, failedOrRefunded: 0 };

async function book(fan: { id: string; arriveAt: number }): Promise<void> {
  let result: OrderStatus | "busy" | "gave-up" | "sold-out" = "gave-up";
  let hasOrder = false;
  for (let tries = 0; tries < 5; tries++) {
    const seat = store.bestFreeSeat();
    if (!seat) {
      result = "sold-out";
      break;
    }
    const held = service.hold(fan.id, [seat]);
    if (!held.ok) continue;
    hasOrder = true;
    let status = await service.pay(held.order!.id);
    if (status === "failed") status = await service.pay(held.order!.id);
    result = status === "paying" ? "gave-up" : status;
    break;
  }
  if (!hasOrder) gate.leave(fan.id);
  if (result === "sold-out") outcomes.soldOut++;
  else if (result === "failed" || result === "refunded") outcomes.failedOrRefunded++;
  else if (result === "gave-up") outcomes.gaveUp++;
  pump();
}

function pump(): void {
  while (queue.length && gate.admit(queue[0]!.id)) {
    const fan = queue.shift()!;
    waits.push(timers.now - fan.arriveAt);
    void book(fan);
  }
}

interface Row {
  t: number;
  queued: number;
  active: number;
  sold: number;
  held: number;
  refunded: number;
  expired: number;
}
const series: Row[] = [];
let soldOutAt: number | undefined;

for (let i = 0; i < FANS; i++) {
  const arriveAt = rng() * ARRIVAL_SECONDS;
  timers.after(arriveAt, () => {
    arrived++;
    queue.push({ id: `fan_${i}`, arriveAt });
    pump();
  });
}

function pumpTick(): void {
  pump();
  if (timers.now < END) timers.after(0.5, pumpTick);
}
pumpTick();

function tick(): void {
  service.sweep();
  pump();
  const c = store.counts();
  series.push({
    t: Math.round(timers.now),
    queued: queue.length,
    active: gate.active,
    sold: store.seatsSold(),
    held: c.holding + c.paying,
    refunded: c.refunded,
    expired: c.expired,
  });
  if (soldOutAt === undefined && store.seatsSold() === SEATS) soldOutAt = timers.now;
  if (timers.now < END) timers.after(TICK, tick);
}
tick();

await timers.run(END);

const sorted = [...waits].sort((a, b) => a - b);
const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;
const stats = { doubleCharged: 0, chargedSeatless: 0 };
for (const order of store.allOrders()) {
  if (order.succeededPayments > 1) stats.doubleCharged++;
  if (order.succeededPayments > 0 && order.status !== "confirmed" && order.status !== "refunded") {
    stats.chargedSeatless++;
  }
}

const summary = {
  seats: SEATS,
  fans: FANS,
  confirmedOrders: store.counts().confirmed,
  seatsSold: store.seatsSold(),
  seatsFreeAtEnd: SEATS - store.seatsSold(),
  soldOutAfterSeconds: soldOutAt,
  doubleSales: store.doubleSoldSeats().length,
  doubleCharges: stats.doubleCharged,
  chargedButSeatless: stats.chargedSeatless,
  lapsedHolds: store.counts().expired,
  heldSeatsBackOnSale: store.returnsToSale,
  refundsIssued: processor.refunds,
  gateWaitP50: pct(50),
  gateWaitP99: pct(99),
  gateWaitMax: sorted.at(-1),
  gateWaitExpectedMax: FANS / ADMIT_RATE,
  peakConcurrentBookings: gate.peakActive,
  gateCap: ADMIT_CAP,
  processorChargeCalls: processor.chargeCalls,
  processorDeliveries: processor.deliveries,
  fansGaveUp: outcomes.gaveUp,
  fansFoundSoldOut: outcomes.soldOut,
};

await Bun.write(
  new URL("../results.json", import.meta.url),
  JSON.stringify({ summary, series }, null, 2) + "\n",
);
console.table(summary);
