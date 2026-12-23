---
title: Ticket booking
summary: Forty people want each seat, and a bank can take minutes to answer. Keep a seat for one buyer, charge once, and let the crowd in at a safe speed.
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

## Functional requirements

- A fan sees the venue's seats marked free, held or sold.
- A fan holds exact seats for ten minutes while they pay.
- A fan pays through the outside processor, and a successful payment becomes
  tickets.
- A hold that lapses returns its seats to sale.
- Fans are admitted in a controlled way when far more arrive than there are
  seats.

"One seat, one fan" is not on this list. It is not a feature a fan uses. It is a
rule every feature must keep, so it goes with the requirements below.

## Non-functional requirements

- Every server agrees on who has a seat, and it is one fan or nobody. The order
  page can show old news for a few seconds.
- The map can be two seconds old. It is a hint, and the hold decides.
- Our own part of a hold or a payment takes less than 300 ms for 99 of 100
  calls. The processor's time comes on top.
- When the processor stops answering, every order resolves in bounded time.
  No card is charged twice, and a fan who is charged but gets no tickets is
  refunded.
- 2 million fans arrive for tens of thousands of seats. The seats must
  stay correct however many arrive.

Arithmetic: a seat is an id, a state, an order and an expiry. In Postgres that is
105 bytes, and 29 more in the indexes. 50,000 seats are under 7 MB, so no event
needs several databases for its size. It needs one place where the changes to one seat
happen one after another. One Postgres with 8 processors made about 10,000 holds a second in our
test. The question does not say how fast the 2 million arrive. If most of them come
in the first two minutes, that is 17,000 a second, so the crowd is the
problem and not the data.

> **Common mistake:** sizing the burst with a number you picked, such as 50,000
> fans for 5,000 seats. The question gives 2 million, 40 times more. Take the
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

- **Seat:** free, held by an order until a time, or sold. The payment adds one more
  state below.
- **Order:** the attempt to buy. It starts as `holding` and ends as
  `confirmed`, `expired` or `refunded`.
- **Ticket:** what the fan owns after paying.
- **Payment:** one attempt to charge an order. A second card after a decline is a
  second attempt.
- **Queue pass:** the waiting room's permission to enter the booking path.
- **Callback receipt:** a processor answer already applied.

The order and the ticket are separate on purpose. An order can fail or expire. A
ticket outlives the order, and it is what a fan shows at the door. Keep the
attempt apart from what it produces.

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

> **Common mistake:** taking no key from the page. A fan who taps Pay twice then looks
> like two payments, because the server cannot tell the second tap from a new try.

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
  S -->|hold all seats at once| D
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

`FOR UPDATE` locks the rows it finds until the transaction ends. Another fan who asks
for the same seat waits a moment, and then sees that it is held.

If fewer rows change than seats asked for, the transaction rolls back and the
fan gets 409. A fan never holds half a pick. See
[holds with an expiry](../concepts/holds-with-expiry.md).

Two details matter:

- **Lock in one order.** Rosa asks for seats 7 and 8 while Iván asks for 8 and 7. If each
  locks one seat and waits for the other, the database has to cancel one of them.
  `ORDER BY seat_id` makes both start with 7. Postgres gives the
  [same advice](https://www.postgresql.org/docs/current/explicit-locking.html).
  We let 64 connections fight over the same 40 seats for ten seconds. In the order
  of the clicks, 2 holds succeeded and 59 were cancelled. In the order of the
  numbers, 255 succeeded and none was cancelled.
- **Use the database's clock.** `now()` is the same clock for every server. Two
  servers with clocks a few seconds apart would disagree about an expired hold.

A release names its order too: it frees a seat only `WHERE order_id = $1`. A late
release of Rosa's old hold then cannot free a seat that Iván holds now.

## Design: stop the clock while the bank thinks

**What is missing:** a hold is not a sale. The simplest way charges the card and then
marks the seats as sold.

Rosa presses Pay at nine minutes and fifty seconds. Her bank says yes twenty seconds
later. The hold is over by then, and Iván has the seats. Rosa has paid for nothing.

```mermaid
flowchart LR
  F[Fan] --> LB[Load balancer] --> S[Booking service]
  S -->|1. paying| D[(Seat store)]
  S -->|2. charge| P[Card processor]
  S -->|3. sold| D
  classDef new fill:#dbeafe,stroke:#2563eb
  class P new
```

So the seat gets a fourth state, `paying`. The ten minutes no longer count
for it: the seat waits for the result of the payment.

1. Check that the hold is this order's and still runs, and move its seats to `paying`.
   If the hold has ended, answer 409. Nothing was charged.
2. Call the processor. The transaction of step 1 is already committed, so a slow bank
   keeps no database locks.
3. On a yes, sell the seats. On a no, put them back to `held` with the end time they
   had, so the fan can try another card.

We built both ways and sent a thousand slow fans through each. They pressed Pay at a
random moment of a 4-second hold, and the bank took up to 2 seconds. When the hold ran
on, 276 of them paid and then got their money back. With `paying`, nobody did. The cost
is that a slow bank keeps good seats off sale.

## Design: write the payment down before the call

**What is missing:** our server can stop right after the bank took the money. The seats
are in `paying`, and nothing on our side says which payment to ask about.

So step 1 also stores a row for this attempt, in the same transaction as the seats:

| Order | Attempt | Amount | State   |
| ----- | ------- | ------ | ------- |
| 9001  | 1       | 180.00 | started |

The service sends the order and the attempt number, `9001-1`, with the charge. Another
server can now find the row and ask the bank what became of `9001-1`. A second card
after a no is attempt 2.

> **Common mistake:** charging first and storing the attempt afterwards. A crash between
> the two leaves a charge that nobody here knows about.

## Design: a hold ends by the clock

```mermaid
stateDiagram-v2
  [*] --> holding: hold
  holding --> paying: pay
  paying --> confirmed: charged
  paying --> failed: declined
  failed --> paying: retry
  holding --> expired: 10 min
  failed --> expired: 10 min
  paying --> expired: 15 min
  expired --> refunded: late yes
```

Nothing has to run at the moment a hold ends. The next fan who asks for the seat
can take it, because the hold query reads the end time. A sweeper comes by later
to mark old orders `expired` and tidy their seats. It leaves seats in `paying`
alone. Those have no end time, and the reconciler below deals with them.

A payment with no answer after 15 minutes is cancelled. A deep dive below shows how.

Check the diagram for one rule: every state that is not final has a way out on
time. A `failed` order is easy to forget. Without its arrow to `expired`, a fan
whose card was declined keeps the seats past ten minutes.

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

**What is missing:** so far every fan reaches the booking service. Each hold is a write
transaction on the most wanted seats. We sent the crowd straight to Postgres to see
where it breaks:

| Fans a second | Holds, 99 of 100 under | Refusals, half under |
| ------------- | ---------------------- | -------------------- |
| 2,000         | 18 ms                  | 2 ms                 |
| 5,000         | 48 ms                  | 2 ms                 |
| 17,000        | 3.0 s                  | 8 to 10 s            |

At 5,000 a second we are far inside our 300 ms. At 17,000 more than 100,000 fans were
waiting for an answer, and most of those answers were a no. The data stayed correct:
no seat was sold twice.

The waiting room admits fans at a fixed rate and caps how many are inside the
booking path. Everyone else gets a position and a wait. The booking endpoints
require a signed pass, so the seat store sees a bounded load whatever the
crowd. See [waiting room](../concepts/waiting-room.md).

The rate protects the store: a few thousand fans a second at most, and fewer when each
fan makes several calls. The cap protects the fan: let in only a few times as many fans
as there are free seats, and let one in when one leaves. The cost is that most fans
wait, and most learn in the queue that the event sold out.

A pass must end, or the room fills once and admits nobody else. It belongs to the
fan, not to an order. It ends when the fan's last open order ends, or when its
time runs out. If it ended with the fan's first finished order, a second fan
would come in while the first still had an order open.

Fans who arrive before the sale opens are shuffled into the line. Strict arrival
order rewards whoever loads the page first.

> **A good place to stop the first time.** The design now sells each seat once and survives
> the crowd. Close the page and say it aloud. The deep dives below are about the bank: an
> answer that is lost, comes twice or never comes. Each one stands alone.

## Deep dive: retry with the same key

A charge call times out. The bank may have taken the money or not.

```mermaid
sequenceDiagram
  participant S as Booking service
  participant P as Card processor
  S->>P: charge, key 9001-1
  Note over S,P: timeout
  S->>P: charge, key 9001-1
  P-->>S: the same payment: yes
```

- **What breaks:** a second plain call can charge the card twice.
- **Fix:** send the attempt's name, `9001-1`, as the idempotency key. The processor
  charges once for each key, and answers a repeated call with the first result.
- **The fan retries too.** Rosa taps Pay twice. The page makes one key for the order's
  payment and sends it with both taps. The server finds the attempt it already stored
  under that key, and starts no other.
- **Cost:** there are two keys, and they are easy to mix up. The page's key stops a second
  attempt. The attempt's name stops a second charge.

Retry for minutes, not days. Processors forget old keys:
[Stripe](https://docs.stripe.com/api/idempotent_requests) may remove one after 24
hours, and the same key then makes a new charge. See
[idempotent payments](../concepts/idempotent-payments.md).

## Deep dive: the bank says yes twice

The processor also reports each result by calling us, which is the callback. It repeats
the call until we answer.

- **What breaks:** the yes comes from our own call and again from the callback. Handled
  twice, it writes the tickets twice.
- **Fix:** keep a receipt for each payment, unique by the payment's id. One transaction
  stores the receipt and sells the seats. The second yes finds the receipt and changes
  nothing.
- **Check the owner as well.** The sale takes only seats that are still this order's. If
  they are not, the fan gets the money back.
- **Cost:** one receipt row for each payment.

## Deep dive: the email that must match the sale

The fan gets the tickets by email.

- **What breaks:** if the server stops after the sale and before the email, no email
  comes. If it sends the email first and the sale then fails, the email is wrong.
- **Fix:** the transaction that sells the seats also writes a row, "email to send". A
  worker reads these rows and sends them. This is called a transactional outbox.
- **Cost:** after a crash the worker may send one email twice, which does little harm.

## Deep dive: ask the processor, do not guess

The charge times out, and no callback ever comes.

- **What breaks:** the seats stay in `paying`, where no clock frees them. If we
  release them without asking, the fan may have paid for them. The processor's own id for
  the payment was in the answer we lost.
- **What we have:** the name we sent with the charge, `9001-1`. The processor can look it
  up.
- **Fix:** a reconciler looks every minute for payments with no answer and asks
  the processor about each one by that name. A yes sells the seats, and a no puts them back to
  `held`. After 15 minutes without a result it cancels the payment at the
  processor, and releases the seats when the cancellation is confirmed.
- **Last resort:** the processor cannot be reached at all. The seats go back on
  sale at 15 minutes anyway. The payment stays on the reconciler's list, and a
  late yes is refunded.
- **Cost:** one more worker, and extra calls to the processor while it is
  struggling. Limit how many it makes at once.

That limit decides how long the cleanup takes. With 100 calls at once we settled 477
payments a second. The [payments lesson](payments.md) covers the reconciler in full.

## Claims and measurement

We built the booking path on a real Postgres. For 40 seconds fans paid while the
processor lost 5% of its answers, refused 10% and went away for 16 seconds, and we
killed one of four servers every 0.4 seconds:

| Claim                                    | Measured                          |
| ---------------------------------------- | --------------------------------- |
| No seat is sold twice                    | 0 of 7,003 orders                 |
| Every charge ends as tickets or a refund | 0 without either, and 766 refunds |
| No seat stays in `paying`                | 0, after 72 seconds               |

The refunds have a cause. To keep the test short, we gave up on a payment after 10
seconds, not 15 minutes, and the processor was away for 16. So many a yes came after its
seats were released.

The waiting room ran in memory, with 50,000 fans for 5,000 seats. It let in
300 a second, with a cap of 400. That cap is far lower than we advise. This test checks that the rules
hold, not how large a crowd they carry:

| Claim                              | Measured                        |
| ---------------------------------- | ------------------------------- |
| The room holds its cap             | At most 400 inside              |
| The last fan waits 167 s at most   | 126 s                           |

The 167 seconds are 50,000 fans at 300 a second. The last fan waited less, because the crowd
took a minute to arrive.

## One rule for every lease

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

## Built and measured

We built the booking path on Postgres and measured it twice on a machine with 24
processors, 8 of them for Postgres. The numbers here are from the first run, and
the second agrees. The code, the results and the guesses the numbers proved wrong
are in the [ticket booking experiment](../../../../experiments/ticket-booking/).

## Go further

[More on booking seats](../further/ticket-booking.md) shows a fan what is free after a
lost seat, stops one fan from holding a whole row, and sells many concerts at once.
