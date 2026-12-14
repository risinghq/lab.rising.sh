---
title: Design a ticket booking system
summary: Let fans pick exact seats, hold them while they pay, and never sell one seat twice.
source: https://grind.lycana.ai/questions/ticket-booking
started: 2026-12-11
status: done
lesson: Give every grant an owner that ends it, on every path, not only the happy one.
---

## Brief

The problem is Grind's, at senior level. A site sells numbered seats for
concerts and matches. A fan picks seats on a map of the venue and has ten
minutes to pay for them. Until then nobody else can take them, and unpaid seats
go back on sale. Another company charges the card.

Two fans must never own the same seat. That is easy on a normal day. When a
famous band goes on sale, far more people arrive in the first minute than there
are seats.

## Design

[The full design](agent-design.md) came before any reference answer. In short:

Every seat write is one atomic check-and-set in the store that owns the
seat. Holds carry a ten-minute expiry and lapse lazily; a sweeper returns
them to sale and expires orders. The charge goes out under an idempotency
key, the processor's callbacks are deduplicated by payment id, and a late
success on a seat already resold is refunded. A waiting room admits the crowd
at a fixed rate, with a cap on the fans who are booking at once.

The [lesson](../../skills/system-design/references/lessons/ticket-booking.md) goes
through the design step by step, with diagrams.

## Build

TypeScript on Bun, fakes in process: [src/](src).

- `store.ts` — seats, orders, callback receipts; every method is the atomic
  step that maps to a Postgres transaction or a Redis Lua script.
- `booking.ts` — the service entry points: `hold`, `pay`, the payment
  callback, `sweep`.
- `processor.ts` — a card processor that can hang, retry and answer twice.
- `gate.ts` — the admission gate: token bucket plus a concurrency cap.
- `clock.ts` — virtual time; every wait is a queued timer, so runs are
  deterministic.
- `simulate.ts` — the on-sale burst; writes [results.json](results.json).
- `chart.ts` — draws the finding as an SVG the README embeds.

```sh
bun test          # races, lapsed holds, duplicate callbacks
bun run simulate  # 50,000 fans for 5,000 seats → results.json + chart
```

## Measurements

One burst: 50,000 fans arrive in the first minute for 5,000 seats; the gate
admits 300 a second with at most 400 inside. The processor hangs on 3% of
charges, declines 5%, and answers 8% twice. The hold TTL is cut to 60 s so
lapses land while the crowd is still there.

![The gate drained a 37,627-fan queue in 184 s; no seat sold twice](charts/on-sale-burst.svg)

| Claim                                                        | Measured                                                                                                   |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| A seat is sold to at most one order                          | 0 double sales across the burst, including re-sales of lapsed seats                                        |
| An order is charged at most once                             | 0 double charges across retries and duplicate callbacks                                                    |
| Every captured charge ends as confirmed tickets or a refund  | 0 charged-but-seatless orders; 103 late successes refunded                                                 |
| Every lapsed hold returns to sale; seats free at the end = 0 | 286 held seats returned and resold; 0 free at the end                                                      |
| Peak concurrent bookings ≤ cap                               | peak 400 concurrent bookings at cap 400                                                                    |
| The last fan's wait ≈ fans ÷ admit rate                      | 125.7 s max, under the 166.7 s bound: arrivals spread over 60 s, so the queue the last fan met was smaller |

## Comparison

Grind marked our design and passed all 16 steps. Three of them had gaps:

- **Scale.** The design sized the burst at 50,000 fans for 5,000 seats. Grind's
  question has about 2 million fans for tens of thousands of seats.
- **Entities.** The design had no Ticket. An order is the attempt; a ticket is
  what the fan owns after paying, and it outlives the order.
- **API.** The pay endpoint takes no idempotency key from the client. Our answer
  also did not say that the fan comes from the session.

Grind's example design differs in three places:

- **Seats move to `paying` before the charge.** A slow payment keeps its seats
  until the processor answers. This design keeps the ten-minute deadline and
  refunds a fan whose seats sold meanwhile. Both keep the invariant. The
  example design costs seats locked by slow payments, and this design costs
  fans who are charged and then refunded.
- **A reconciler asks the processor about unknown payments.** This design waits
  for a callback and lets the sweeper expire the order.
- **The waiting room shuffles fans who arrived before the start.** This design
  admits strictly by arrival, which rewards whoever loads the page first.

Reading the code found four bugs that a review of the design could not show:

- orders that failed never expired;
- waiting-room passes were never released;
- a charge was sent before its key was recorded;
- a fan's pass was released while another of their orders was open.

## Lesson

A hold, a payment in flight and a waiting-room pass are all grants: one party
gets something scarce until an event ends it. Every defect the review found
was a grant with no end on some path, or an end that fired for the wrong
holder. For each grant, name who ends it and on which events, including
failure, expiry and a holder with several grants at once. The concept pages go
further on [holds](../../skills/system-design/references/concepts/holds-with-expiry.md),
[idempotent payments](../../skills/system-design/references/concepts/idempotent-payments.md)
and the [waiting room](../../skills/system-design/references/concepts/waiting-room.md).
