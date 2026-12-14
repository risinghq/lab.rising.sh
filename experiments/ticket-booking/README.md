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

There are two builds, both TypeScript on Bun.

The first one is a simulation in memory. It tests the waiting room and the order
of the steps, on a clock that the test moves:

- `store.ts`, `booking.ts`: seats, orders, and the steps hold, pay, callback and
  sweep.
- `processor.ts`: a card processor that can hang, retry and answer twice.
- `gate.ts`: the waiting room, with a rate and a cap on the fans inside.
- `clock.ts`, `simulate.ts`, `chart.ts`: the clock, the burst and the chart.

The second one runs on Postgres. It changes two things after the comparison
below: seats move to `paying` before the charge, and a reconciler asks the bank
about payments without an answer.

- `schema.sql`: seats, orders, payments, the row for each fan, and the emails to
  send.
- `seats.ts`: hold, release, the map, and the read of one section.
- `payments.ts`, `checkout.ts`, `bank.ts`: the payment before the charge, the
  charge, and the reconciler.

```sh
bun test          # races, lapsed holds, duplicate callbacks
bun run simulate  # 50,000 fans for 5,000 seats, in memory
bun run measure   # 50,000 seats on a real Postgres
```

## Measurements

We ran the Postgres build twice on a rented machine with 24 processors (AMD EPYC
7B13) and 47 GB of memory. Postgres had 8 of them. Both runs gave the same
picture. Where they differ, the text gives both numbers.

| Claim in the lesson before we measured | Measured |
| --- | --- |
| A seat is about 100 bytes, so 50,000 seats are 5 MB | 105 bytes, and 29 more in the indexes. 50,000 seats are 6.7 MB. |
| Two fans can never hold one seat | 0 seats sold twice in every run |
| Locking the seats in one order avoids deadlocks | 0 deadlocks in order. In the order of the clicks, almost every hold fails. |
| Counting a fan's seats first does not stop ten tabs | Ten tabs got 40 seats in 200 of 200 rounds. With a locked row, never more than 8. |
| If the hold runs out during the payment, a fan can pay for nothing | 28% of a thousand slow fans paid and lost the seats. With the clock stopped, nobody did. |
| A reconciler settles every payment without an answer | All settled 70 seconds after the test, although the bank was away for 16 seconds and 92 servers were killed |
| "Holds time out for everyone" when the crowd comes in | **Wrong at 5,000 fans a second.** 99 of 100 holds still took under 50 ms. It is right at 17,000. |

### One Postgres takes 10,000 holds a second

A fan takes two seats, with 64 connections open. Postgres did 10,600 holds a
second and 10,300 in the second run, with 7 of its 8 processors busy. 99 of 100
holds took 12 ms or less. With 128 connections the number did not rise, and the
slowest holds took three times as long.

### The crowd hurts the fans who are refused

50,000 seats go on sale, and each fan takes two that the map of the last second
showed as free.

| Fans a second | Holds, 99 of 100 under | Refusals, half under | Fans waiting at the worst moment |
| --- | --- | --- | --- |
| 400 | 19 ms | 3 ms | 32 |
| 2,000 | 18 ms | 2 ms | 74 |
| 5,000 | 48 ms | 2 ms | 322 |
| 17,000 | 3.0 s | 8 to 10 s | 108,000 to 117,000 |

2 million fans in two minutes are 17,000 a second. The seats were gone either
way, and none was sold twice. Without a waiting room, a fan waits ten seconds to
read that somebody else was faster.

### The order of the clicks stops the sale

64 connections fight over the same 40 seats, and each wants eight of them. In ten
seconds:

| How the seats are locked | Holds | Deadlocks |
| --- | --- | --- |
| One after another, in the order of the clicks | 2 and 3 | 59 and 78 |
| In one statement, by number | 255 and 257 | 0 |
| By number, and skip a locked seat | 57 and 31 | 0 |

Postgres looks for a deadlock only after a lock has waited for a second, so each
one costs a second. `SKIP LOCKED` is made for a queue of jobs. Here a fan who
skips a seat loses the whole pick.

### The clock has to stop during the payment

A thousand fans have 4 seconds to pay, press the button at a random moment, and
the bank takes up to 2 seconds.

| During the payment | Got tickets | Paid, then got the money back |
| --- | --- | --- |
| The hold runs on | 723 and 706 | 276 and 294 |
| The seats are `paying` | 997 and 998 | 0 |

### The reconciler settles everything, and then has a long list

For 40 seconds fans pay while the bank loses 5% of its answers, refuses 10%, and
is away for 16 seconds. One of four servers is killed every 0.4 seconds. At the
end, 5,494 payments had no result, and 5,251 in the second run. All were settled
after 72 and 68 seconds. No card was charged without tickets or a refund, no seat
was left in `paying`, and none was sold twice.

How long the list takes depends on how many calls run at once. With a bank that
answers in 200 ms, the reconciler settled 5 payments a second one at a time, 98
with 20 at once and 477 with 100.

### A map is small when a seat is one letter

| What we send for 50,000 seats | Size |
| --- | --- |
| JSON with the number and the state | 1.3 MB |
| One letter for each seat | 50 KB |
| The letters, compressed | 8 KB |

The whole map took 8 to 12 ms to read. A section of 250 seats took 0.2 ms.

### The waiting room, in memory

50,000 fans arrive in the first minute for 5,000 seats. The room admits 300 a
second with at most 400 inside. The processor hangs on 3% of the charges,
declines 5%, and answers 8% twice. A hold ends after 60 seconds, so that some end
while the crowd is still there.

![The gate drained a 37,627-fan queue in 184 s; no seat sold twice](charts/on-sale-burst.svg)

| Claim | Measured |
| --- | --- |
| A seat is sold to at most one order | 0 sold twice, also among seats that came back |
| An order is charged at most once | 0 charged twice |
| Every charge ends as tickets or a refund | 0 without either. 103 late answers were refunded. |
| Every hold that ends returns its seats | 286 seats came back and were sold. 0 were free at the end. |
| The room holds its cap | At most 400 inside |
| The last fan waits for fans ÷ rate | 125.7 s, under the limit of 166.7 s, because the fans arrive over 60 s |

### What these numbers do not show

- A refused fan does not try again. Real fans do, so a real crowd is worse.
- The bank is our own program. The reconciler asked after 3 seconds and gave up
  after 10, where the lesson says 1 and 15 minutes.
- The burst on Postgres had no waiting room in front, and the waiting room ran in
  memory. We never ran both together.
- There was one event and one Postgres. We did not split events over databases.
- When a server dies before the charge, the bank knows nothing about the payment.
  The seats then stay in `paying` until the reconciler gives up, 15 minutes later.
  Nobody is charged, but the seats are off sale for that time.

## Comparison

Grind marked our design and passed all 16 steps. Three of them had gaps:

- **Scale.** The design sized the burst at 50,000 fans for 5,000 seats. Grind's
  question has about 2 million fans for tens of thousands of seats.
- **Entities.** The design had no Ticket. An order is the attempt; a ticket is
  what the fan owns after paying, and it outlives the order.
- **API.** The pay endpoint takes no idempotency key from the client. Our answer
  also did not say that the fan comes from the session.

Grind's example design differed in three places. We built the first two on
Postgres:

- **Seats move to `paying` before the charge.** Our design let the hold run on and
  gave the money back. The test with slow fans shows what that costs: more than
  one in four of them.
- **A reconciler asks the processor about unknown payments.** Our design waited
  for a callback and let the sweeper expire the order.
- **The waiting room shuffles fans who arrived before the start.** Our design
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
