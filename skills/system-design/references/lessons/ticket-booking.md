---
title: Sell numbered seats for a concert
summary: Forty people want each seat, and a bank can take minutes to answer. Keep a seat for one buyer, charge the card once, and let the crowd in at a speed the database can take.
---

# Worked example: booking seats for a concert

## The problem

A concert hall sells numbered seats. A fan picks places on a map, and they are
kept for ten minutes while the fan pays by card. An outside company charges the
card. Without a payment, the seats can be bought again. Two fans must never end
up with the same seat.

- Scale: 50,000 seats, and 2 million people on the page when a popular sale
  opens.
- Out of scope: accounts and sign-in, drawing the seat map, refunds a fan asks
  for, resale, pricing tiers.

Four questions change the design. Ask them, then state the answer you assume:

- **Does a fan pick exact seats, or a section?** Exact seats. Standing tickets
  would need only a count.
- **How many seats fit in one order?** Up to eight, and the fan gets all of them
  or none.
- **What happens to a payment that is slow?** The seats stay with the fan until
  the result is known. After 15 minutes we cancel the payment and sell them again.
- **Must the seat map be exact?** No. It can be a few seconds old. The hold
  decides.

In the steps below, **Met** marks what our first answer got right, and
**Missed** marks what it left out.

## Functional requirements

- A fan sees the venue's seats marked free, held or sold.
- A fan holds exact seats for ten minutes while they pay.
- A fan pays through the outside processor, and a successful payment becomes
  tickets.
- A hold that lapses returns its seats to sale.
- Fans are admitted in a controlled way when far more arrive than there are
  seats.

> **Met:** "one seat, one fan" is stated as an invariant, not a feature, and
> the problem says what is out of scope.

## Non-functional requirements

- Every server agrees on who has a seat, and it is one fan or nobody. The order
  page can show old news for a few seconds.
- The map can be two seconds old. It is a hint, and the hold decides.
- Our own part of a hold or a payment takes less than 300 ms for 99 of 100
  calls. The processor's time comes on top.
- When the processor stops answering, every order resolves in bounded time.
  No card is charged twice, and no fan is charged without tickets.
- 2 million fans arrive for tens of thousands of seats. The seat store sees
  only what the waiting room admits.

Arithmetic: a seat is an id, a state, an order and an expiry. In Postgres that is
105 bytes, and 29 more in the indexes. 50,000 seats are under 7 MB, so no event
needs sharding for size. It needs one place where all writes to one seat
serialize. One Postgres with 8 processors made about 10,000 holds a second in our
test. 2 million fans in two minutes are 17,000 a second, so the crowd is the
problem and not the data.

> **Missed:** the scale. The first draft sized the burst at 50,000 fans for
> 5,000 seats, a number its author picked. The question's own figure is 40
> times larger, and it decides how big the waiting room must be. Take the
> scale from the problem.

## Core entities

```mermaid
erDiagram
  EVENT ||--o{ SEAT : has
  FAN ||--o{ ORDER : places
  ORDER ||--o{ SEAT : holds
  ORDER ||--o{ PAYMENT : "charged by"
  ORDER ||--o{ TICKET : produces
  FAN ||--o| QUEUE_PASS : holds
  PAYMENT ||--o{ CALLBACK_RECEIPT : has
```

- **Seat:** free, held by an order until a time, paying, or sold. A seat in
  `paying` has no end time: it stays off sale until the payment has a result.
- **Order:** the attempt to buy. It starts as `holding` and ends as
  `confirmed`, `expired` or `refunded`.
- **Ticket:** what the fan owns after paying.
- **Payment:** one attempt to charge an order, with its own key at the
  processor. A second card after a decline is a second attempt.
- **Queue pass:** the waiting room's permission to enter the booking path.
- **Callback receipt:** a processor answer already applied.

> **Missed:** the ticket. An order can fail or expire. A ticket outlives the
> order, and it is what a fan shows at the door. Keep the attempt apart from
> what it produces.

## API

- Identity: the fan comes from the session, `Authorization: Bearer <token>`,
  never from the body.
- `POST /events/{id}/queue` returns the fan's place in line. When their turn
  comes, it returns a signed pass.
- `GET /events/{id}/seats` returns every seat and its state.
- `POST /events/{id}/holds` with the seats and the pass returns
  `201 {orderId, expiresAt}`, or `409` with the seats already taken and what is
  free near them now. Nothing is held on a conflict.
- `POST /orders/{id}/payment` with `Idempotency-Key` returns
  `200 confirmed | failed`, `202 paying` when the bank has not answered yet, or
  `409` when the hold has ended. After a 202 the page asks `GET /orders/{id}`.
- `POST /payments/callback` takes the processor's signed message. Sending the
  same message again changes nothing.

> **Met:** a 409 that names the conflicting seats, a 202 for a payment still
> in flight, and a webhook that tolerates repeats.

> **Missed:** the idempotency key. The first draft derived the processor key
> from the order but took no key from the client, so a fan's double tap could
> not be told from a retry. Every retryable write with an outside effect takes
> one.

## Design: the seat map may be a second old

```mermaid
flowchart LR
  F[Fan] --> LB[Load balancer] --> S[Booking service]
  S --> C[(Seat read cache, 1 s)]
  C -.->|miss| D[(Seat store)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class S,C,D new
```

The map is a cached read of seat state, refreshed every second or so. A burst
of viewers costs one store read per second, not one per viewer. A fan may see
a seat free that another fan just held, and learns it at the hold.

Send the states as one letter for each seat, in the order of the seat numbers. The
plan of the venue never changes, so the page loads it once. 50,000 seats as JSON
are 1.3 MB. As letters they are 50 KB, and 8 KB after compression.

## Design: hold all the seats or none

```mermaid
flowchart LR
  F[Fan] --> LB[Load balancer] --> S[Booking service]
  S --> C[(Seat read cache, 1 s)]
  C -.->|miss| D[(Seat store)]
  S -->|hold all seats, one transaction| D
  classDef new fill:#dbeafe,stroke:#2563eb
  class D new
```

One transaction stores the order and changes every seat the fan picked. It may
change a seat that is free, or one whose hold is past its end time:

```sql
WITH open_seat AS (
  SELECT seat_id FROM seat
  WHERE event_id = $2 AND seat_id = ANY($3)
    AND (state = 'free' OR (state = 'held' AND expires_at < now()))
  ORDER BY seat_id
  FOR UPDATE
)
UPDATE seat
SET state = 'held', order_id = $1, expires_at = now() + interval '10 min'
FROM open_seat
WHERE seat.event_id = $2 AND seat.seat_id = open_seat.seat_id;
```

If fewer rows change than seats asked for, the transaction rolls back and the
fan gets 409. A fan never holds half a pick. See
[holds with an expiry](../concepts/holds-with-expiry.md).

Two details matter:

- **Lock in one order.** Rosa asks for seats 7 and 8 while Iván asks for 8 and
  7. If each locks one seat and waits for the other, the database has to cancel
  one of them. `ORDER BY seat_id` makes both start with 7. Postgres gives the
  [same advice](https://www.postgresql.org/docs/current/explicit-locking.html).
  We let 64 connections fight over the same 40 seats for ten seconds. In the order
  of the clicks, 2 holds succeeded and 59 were cancelled. In the order of the
  numbers, 255 succeeded and none was cancelled.
- **Use the database's clock.** `now()` is the same clock for every server. Two
  servers with clocks a few seconds apart would disagree about an expired hold.

A release names its order too: it frees a seat only `WHERE order_id = $1`. A late
release of Rosa's old hold then cannot free a seat that Iván holds now.

> **Met:** the check and the write are one step in the store that owns the
> seat, so two servers cannot hold one seat.

## Design: record the payment before the charge

```mermaid
flowchart LR
  F[Fan] --> LB[Load balancer] --> S[Booking service]
  S -->|paying, then sold| D[(Seat store + receipts)]
  S -->|charge with a key| P[Card processor]
  P -.->|signed callback| S
  classDef new fill:#dbeafe,stroke:#2563eb
  class P,D new
```

The steps run in this order:

1. In one transaction, check that the hold is this order's and still runs, move
   its seats to `paying`, and store the payment attempt with its key. If the hold
   has ended, answer 409. Nothing was charged.
2. Call the processor with that key. The transaction is already committed, so a
   slow processor keeps no database locks.
3. Store the payment id the processor returns. Support and the reconciler need
   it to look the payment up.
4. On a yes, store the receipt and sell the seats in one transaction. On a no,
   put the seats back to `held` with the end time they had, so the fan can try
   another card. A repeated callback finds the receipt and changes nothing.

The key is the order id and the attempt number. A retry after a timeout sends the
same key, so it is the same payment. A second card is a new attempt with a new
key.

The confirmation email must not be lost or sent for a sale that rolled back. The
same transaction writes an "email to send" row, and a worker sends it afterwards.
This is called a transactional outbox. The worker can send one twice after a
crash, which is harmless for an email.

While a seat is in `paying`, no other fan can take it, so a yes almost always
finds its seats. The sale still checks that they belong to this order. If they do
not, the fan gets the money back. See
[idempotent payments](../concepts/idempotent-payments.md).

> **Met:** one key from retry to processor, a receipt per callback, and the
> ownership check where the seat lives.

## Design: a hold ends by the clock

```mermaid
stateDiagram-v2
  [*] --> holding: hold
  holding --> paying: pay
  paying --> confirmed: charged
  paying --> failed: declined
  failed --> paying: retry
  holding --> expired: 10 min over
  failed --> expired: 10 min over
  paying --> expired: 15 min over
  expired --> refunded: late yes
```

Nothing has to run at the moment a hold ends. The next fan who asks for the seat
can take it, because the hold query reads the end time. A sweeper comes by later
to mark old orders `expired` and tidy their seats. It leaves seats in `paying`
alone. Those have no end time, and the reconciler below deals with them.

> **Missed, in our first build:** the code never expired `failed`
> orders. A fan whose card was declined kept the seats past ten minutes. The
> state diagram is the fix: every non-terminal state has an exit on time.

## Design: the crowd waits in a room

```mermaid
flowchart LR
  F[2 million fans] --> G[Waiting room]
  G -->|pass, fixed rate, cap inside| S[Booking service]
  G -.->|position and wait| F
  S -->|hold, confirm| D[(Seat store)]
  S -->|charge| P[Card processor]
  classDef new fill:#dbeafe,stroke:#2563eb
  class G new
```

The waiting room admits fans at a fixed rate and caps how many are inside the
booking path. Everyone else gets a position and a wait. The booking endpoints
require a signed pass, so the seat store sees a bounded load whatever the
crowd. See [waiting room](../concepts/waiting-room.md).

> **Missed, in our first build:** passes were never released, so the room
> filled once and admitted nobody else. The next fix released the pass when
> any of the fan's orders finished, which let a second fan in while the first
> still had an order open. A pass belongs to a fan; it ends when the fan's
> last open order ends, or when its TTL lapses.

## Deep dive: stop the clock during the payment

Rosa presses Pay at nine minutes and fifty seconds. Her bank says yes twenty
seconds later, when the hold is over.

- **What breaks:** if the hold still counts down, another fan can take the seats
  while the bank thinks. Then Rosa has paid for seats that are gone.
- **Fix:** move the seats to `paying` before the charge. The end time no longer
  applies, so only the result of the payment can free them.
- **Cost:** a slow bank keeps good seats off sale, for up to 15 minutes.

We built both ways and sent a thousand slow fans through each. They pressed Pay at a
random moment of a 4-second hold, and the bank took up to 2 seconds. When the hold ran
on, 276 of them paid and then got their money back. With `paying`, nobody did. No
seat was sold twice either way.

> **Missed:** the `paying` state. Our first answer had the refund only. Grind's
> example design claims the seats first, and we took that from it.

## Deep dive: retry with the same key

A charge call times out. The processor may or may not have taken the card.

```mermaid
sequenceDiagram
  participant S as Booking service
  participant P as Card processor
  S->>P: charge(key = order o, attempt 1)
  Note over S,P: timeout
  S->>P: charge(key = order o, attempt 1)
  P-->>S: same payment, success
  P-->>S: callback (payment 9)
  P-->>S: callback (payment 9) again
  Note over S: second callback: receipt exists, dropped
```

- **What breaks:** a naive retry charges twice; a naive confirm applies the
  repeated callback twice.
- **Fix:** retry with the same key, and keep one receipt per payment id.
- **Cost:** one receipt row per payment.

Retry for minutes, not days. Processors forget old keys:
[Stripe](https://docs.stripe.com/api/idempotent_requests) may remove one after 24
hours, and the same key then makes a new charge.

> **Missed, in our first build:** the code sent the charge before it
> recorded the key. A crash between the two left a charge with no record. Write
> the intent first, then call.

## Deep dive: ask the processor, do not guess

The charge times out, and no callback ever comes.

- **What breaks:** the seats stay in `paying`, where no clock frees them. If we
  release them without asking, the fan may have paid for them.
- **Fix:** a reconciler looks every minute for payments with no answer and asks
  the processor about each one. A yes sells the seats, and a no puts them back to
  `held`. After 15 minutes without a result it cancels the payment at the
  processor, and releases the seats when the cancellation is confirmed.
- **Last resort:** the processor cannot be reached at all. The seats go back on
  sale at 15 minutes anyway. The payment stays on the reconciler's list, and a
  late yes is refunded.
- **Cost:** one more worker, and extra calls to the processor while it is
  struggling. Limit how many it makes at once.

That limit decides how long the cleanup takes. With a processor that answers in 200
ms, we settled 5 payments a second one at a time, 98 with 20 calls at once, and 477
with 100. After a processor was away for 16 seconds we had more than 5,000 open
payments, and the last one was settled about 70 seconds after the sale stopped.

## Deep dive: admit only what the database can take

2 million fans arrive in two minutes for 50,000 seats.

- **What breaks:** every fan's hold is a write transaction on the hottest
  seats. The store queues them, and every fan waits.
- **Fix:** the waiting room keeps the crowd at the edge, where nodes can be
  added, and admits only what the hold path can take.
- **Cost:** most fans wait, and most learn the event sold out while in the
  queue.

We sent the crowd to Postgres without a waiting room, to see where it breaks:

| Fans a second | Holds, 99 of 100 under | Refusals, half under |
| --- | --- | --- |
| 2,000 | 18 ms | 2 ms |
| 5,000 | 48 ms | 2 ms |
| 17,000 | 3.0 s | 8 to 10 s |

At 5,000 a second we are far inside our 300 ms. At 17,000 more than 100,000 fans were
waiting for an answer, and most of those answers were a no. The data stayed correct:
no seat was sold twice. So admit a few thousand fans a second at most, and fewer when
each fan makes several calls.

> **Met:** the burst is moved off the store that must serialize.

## Deep dive: after a no, show what is free now

Rosa picks two seats, and Iván has just taken one of them. She gets a 409. Her map is
up to two seconds old, and in a busy sale other seats on it are gone too.

- **What breaks:** she clicks the next seat on the old map and gets another 409. Each
  failed try is one more transaction on the busiest rows, and she gives up.
- **Fix:** the 409 carries the state of that section, read from the seat store and not
  from the cache. The page redraws the section and marks the lost seat. The same
  answer also refreshes the cached section for everyone.
- **Do not take other seats for her.** Two seats together may be all she wants. Offer
  the nearest free pair, and let her press the button.
- **Cost:** one extra read for each failed hold. Read the section, a few hundred
  seats, and not all 50,000.

## Deep dive: stop one fan from holding a whole row

A fan may hold eight seats. A reseller opens ten tabs and holds eight in each, again and
again. Nothing is sold, and the seats look gone.

- **What breaks:** the limit of eight is checked for each request. Ten requests
  pass it. Counting the fan's holds first does not help, because ten tabs can all
  count zero at the same moment.
- **Fix:** keep one row for each fan and event, with the number of seats they hold.
  The hold transaction locks that row first, checks the limit, then takes the seats.
  The second tab waits for the first and sees its count. We let ten tabs ask for four
  seats each, 200 times. With the count alone the fan got all 40 seats every time.
  With the locked row it was never more than eight.
- **Lock in one order here too:** the fan's row, then the seats by number. A release
  and the sweeper use the same order.
- **Count expired holds by the clock.** The sweeper may be late. If the limit counts a
  hold that ended a minute ago, an honest fan is refused.
- **Holding again and again** needs a second limit: the number of holds a fan may start
  in an hour.
- **Cost:** one more locked row in each hold. It stops one account, not a thousand
  accounts. For those, the waiting room gives one pass to each checked account.

## Deep dive: many concerts on sale at once

Two hundred concerts go on sale on the same Friday. One database cannot take the holds
of all of them.

```mermaid
flowchart LR
  S[Booking service] --> M[Map: event to database]
  M --> A[(Seats, orders, payments: events 1 to 99)]
  M --> B[(Seats, orders, payments: events 100 to 199)]
  A -->|changes| T[(My tickets, by fan)]
  B -->|changes| T
  classDef new fill:#dbeafe,stroke:#2563eb
  class M,A,B,T new
```

- **What breaks:** the total number of writes, although each concert is small.
- **Fix:** put everything that belongs to one event in one database. A hold changes
  seats and an order of one event, so it stays one transaction in one place. Put a
  very large concert alone on its own database.
- **It does not help one famous concert.** Its 2 million fans all want the same 50,000
  rows, and those rows are still in one place. More databases change nothing there.
  The waiting room is the answer to that problem, so do not offer this one for it.
- **The bank's message has to find its database.** It knows the payment and not the
  event. Put the event id in the order id that we send with the charge, and the
  answer brings it back.
- **Cost:** "my tickets" crosses every database. It becomes a copy, sorted by fan, that
  is filled from the changes and is a little late.

We did not build this part. Our tests have one event and one database.

## Claims and measurement

We built the booking path on a real Postgres. For 40 seconds fans paid while the
processor lost 5% of its answers, refused 10% and went away for 16 seconds, and we
killed one of four servers every 0.4 seconds:

| Claim | Measured |
| --- | --- |
| No seat is sold twice | 0 of 7,003 orders |
| Every charge ends as tickets or a refund | 0 without either, and 766 refunds |
| No seat stays in `paying` | 0, after 72 seconds |

The waiting room ran in memory, with 50,000 fans for 5,000 seats and a cap of 400:

| Claim | Measured |
| --- | --- |
| The room holds its cap | At most 400 inside |
| The last fan waits for fans ÷ rate | 126 s, under the limit of 167 s |

> **Met:** every claim. The bugs above only showed when we built it.

## What we took from another answer

Grind, the site this question comes from, has an example design. It had three
things that ours did not:

- Seats move to `paying` before the charge. This lesson now does the same.
- A reconciler asks the processor about payments with no answer. Our first
  answer waited for a callback that may never come.
- Fans who arrive before the on-sale starts are shuffled. Strict arrival
  order rewards whoever loads the page first.

A hold, a payment in flight and a pass have one thing in common. Each gives
somebody a scarce thing for a while. Name who ends each one, and on which events:
success, failure, expiry, and a holder with several at once.

## Other designs that work

- **Keep holds in Redis.** A key per seat with a ten-minute expiry is fast and
  cleans itself up. The sale still goes to the database, so a seat's state now
  lives in two places, and a Redis failover can lose a hold. The database must
  still refuse a second sale. Pick it when holds outgrow one database.
- **Let the system pick the seats.** The fan chooses a section and a number, and
  the service takes the best free ones. Fans stop competing for the same seat.
  Pick it when speed matters more than the exact place.
- **Sell in order of a queue.** One worker per event handles holds one at a time.
  There are no locks to reason about, but the worker sets the speed, and each fan
  waits for an answer.

## Say it in a minute

"One rule decides the design: a seat has one owner. Seats live in one database,
and a hold is a transaction that takes every seat the fan picked or none, with a
ten-minute expiry. An expired hold counts as free, so nothing depends on a
cleanup job. Before I charge the card, I move the seats to paying and store the
attempt, so the hold cannot run out while the bank thinks. Every retry sends the
same key, so a card is charged once. If the processor is silent, a reconciler asks
it. After 15 minutes it cancels the payment and then frees the seats. One Postgres
takes about 10,000 holds a second, and a big on-sale brings more fans than that. So a
waiting room lets them in at a speed the seat database can handle."

## How this lesson was made

Grind, by Lycana, marked our first answer at senior level. Then we built a
simulation and found more mistakes in it. The **Missed** notes come from both. Last,
we built the booking path on Postgres and measured it twice on a machine with 24
processors, 8 of them for Postgres. The numbers here are from the first run, and the
second agrees. The code and the results are in the
[ticket booking experiment](../../../../experiments/ticket-booking/).
