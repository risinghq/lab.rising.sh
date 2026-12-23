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
- **Must the seat map be exact?** No. It can be two seconds old. The hold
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
- The map opens in under 300 ms and can be two seconds old. It is a hint, and the hold decides.
- Our own part of a hold or a payment takes less than 300 ms for 99 of 100
  calls. The processor's time comes on top.
- When the processor stops answering, every order resolves in bounded time.
  No card is charged twice, and a fan who is charged but gets no tickets is
  refunded.
- 2 million fans arrive for tens of thousands of seats. The seats must
  stay correct however many arrive.

Arithmetic:

- 20,000 concerts sell at once, but all of them together sell only 1,000 tickets a minute on a quiet
  day. One database takes that easily. The one concert that everybody wants decides the design.
- A seat takes about 134 bytes in Postgres with its indexes. 50,000 seats are under 7 MB, so the
  data is tiny.
- The question does not say how fast the 2 million arrive. If all of them come in the first two
  minutes, that is 17,000 a second. One Postgres made about 10,000 holds a second in our test. So
  the crowd is the problem, and not the data.

## Core entities

```mermaid
erDiagram
  EVENT ||--o{ SEAT : has
  FAN ||--o{ ORDER : places
  ORDER ||--o{ SEAT : holds
  ORDER ||--o{ TICKET : produces
```

- **Seat:** free, held by an order until a time, or sold.
- **Order:** the attempt to buy, with the seats the fan picked.
- **Ticket:** what the fan owns after paying.

The order and the ticket are separate on purpose. An order can fail or expire. A
ticket outlives the order, and it is what a fan shows at the door. Keep the
attempt apart from what it produces.

## API

The fan comes from the session, never from the body.

- `GET /events/{id}/seats` returns every seat and its state.
- `POST /events/{id}/holds` with the seats returns `201 {orderId, expiresAt}`, or `409` with the
  seats already taken. Nothing is held on a conflict.
- `POST /orders/{id}/payment` returns `200` with yes or no, `202` when the bank has not answered
  yet, or `409` when the hold has ended.
- `GET /orders/{id}` returns what became of the order. The page asks it after a `202`.

A fan may tap Pay twice. So the page sends a key with the payment, and the same key means the same
payment.

## Design: the seat map may be old

```mermaid
flowchart LR
  F[Fan] --> LB[Load balancer] --> S[Booking service]
  S --> C[(Seat read cache, 1 s)]
  C -.->|miss| D[(Seat store)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class S,C,D new
```

Several servers run the booking service. The load balancer in front of them gives each request to one
of them, and stops using a server that does not answer.

The map is a cached read of seat state, refreshed every second. With the way to the phone it stays
inside the two seconds we promised. A burst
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

A fan who picks four seats wants all four. So one transaction stores the order and changes every
seat of the pick. If it changes fewer than four, it undoes everything, and the fan gets `409`.

It may take a seat that is free, or one whose hold is over:

```sql
UPDATE seat
SET state = 'held', order_id = $1, expires_at = now() + interval '10 min'
WHERE event_id = $2 AND seat_id = ANY($3)
  AND (state = 'free' OR (state = 'held' AND expires_at < now()));
```

- **The check and the change are one step.** Another fan who asks for the same seat waits until this
  transaction ends. Then the check runs again, and the seat is held.
- **`now()` is the clock of the database.** So all servers agree on when a hold is over.

A deep dive below adds the order in which the seats are locked. See
[hold a seat for ten minutes](../concepts/holds-with-expiry.md).


## Design: stop the clock while the bank thinks

**What is missing:** a hold is not a sale. The simplest way charges the card and then
marks the seats as sold.

**What breaks:** Rosa presses Pay at nine minutes and fifty seconds. Her bank says yes twenty seconds
later. The hold is over by then, and Iván has the seats. Rosa has paid for nothing.

**Fix:** the seat gets a fourth state, `paying`. The ten minutes no longer count for it. The seat waits
for the result of the payment.

**Cost:** a slow bank keeps good seats off sale.

## Design: the three steps of a payment

```mermaid
flowchart LR
  F[Fan] --> LB[Load balancer] --> S[Booking service]
  S -->|1. paying| D[(Seat store)]
  S -->|2. charge| P[Card processor]
  S -->|3. sold| D
  classDef new fill:#dbeafe,stroke:#2563eb
  class P new
```

1. Check that the hold is this order's and still runs, and move its seats to `paying`.
   If the hold has ended, answer 409. Nothing was charged.
2. Call the processor. The transaction of step 1 is already committed, so a slow bank
   keeps no database locks.
3. On a yes, sell the seats. On a no, put them back to `held` with the end time they
   had, so the fan can try another card.

We sent a thousand slow fans through both ways. When the hold ran on during the payment, 276 of them
paid and then got their money back. With `paying`, nobody lost a seat after pressing Pay.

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

Iván holds two seats, closes the page and never comes back.

Nothing has to run at the moment his hold ends. The next fan who asks for a seat can take it,
because the hold query reads the end time. A cleanup job comes by later and marks old orders as
expired. It leaves seats in `paying` alone, because those have no end time.

**What if the card was declined?** The seats went back to `held` with the end time they had. So a
fan whose card failed cannot keep them past the ten minutes either.

## Design: the crowd waits in a room

**What is missing:** so far every fan reaches the booking service, and each hold is a write on the
most wanted seats. We sent the crowd straight to Postgres:

| Fans a second | 99 of 100 holds took under |
| ------------- | -------------------------- |
| 5,000         | 48 ms                      |
| 17,000        | 3.0 s                      |

**What breaks:** at 17,000 a second, more fans arrive than Postgres can answer. Over 100,000 of them
were waiting, and most only waited for a no. No seat was sold twice, but nobody could use the
page.

**Fix:** a waiting room in front. It gives each fan a place in line, and later a pass that nobody
can forge. The booking service refuses everyone without one.

```mermaid
flowchart LR
  F[2 million fans] --> G[Waiting room]
  G -->|pass| S[Booking service]
  G -.->|position and wait| F
  S -->|hold, confirm| D[(Seat store)]
  S -->|charge| P[Card processor]
  classDef new fill:#dbeafe,stroke:#2563eb
  class G new
```

**Cost:** most fans wait, and most learn in the line that the event sold out.

## Design: how many fans to let in

**What breaks:** a room that lets everybody in at once is no room, and one that lets in too few
leaves seats unsold. Set two limits:

- **A rate protects the store.** Let in at most a few thousand fans a second.
- **A cap protects the fan.** Let in only a few times as many fans as there are free seats, and let
  one in when one leaves.

Who stands first? Everybody who came before the sale opened gets a random place, so nobody gains from
a script that comes early. The [waiting room](../concepts/waiting-room.md) page has more on this.

> **A good place to stop the first time.** The design now sells each seat once and survives
> the crowd. Close the page and say it aloud, or try the
> [drill](../quizzes/ticket-booking.md). Its question about a call that times out needs the deep dives. The deep dives below are about two fans in each
> other's way, and about the bank: an answer that is lost, comes twice or never comes.

## Deep dive: two fans block each other

Rosa asks for seats 7 and 8 while Iván asks for 8 and 7.

- **What breaks:** each locks one seat and waits for the other. This is a deadlock, and the database
  has to cancel one of them. We let 64 connections fight over the same 40 seats for ten seconds.
  Only 2 holds succeeded.
- **Fix:** lock in one order. A query first locks the seats by number, and the change follows in the
  same transaction. Both then start with 7:

```sql
SELECT seat_id FROM seat
WHERE event_id = $2 AND seat_id = ANY($3)
  AND (state = 'free' OR (state = 'held' AND expires_at < now()))
ORDER BY seat_id
FOR UPDATE;
```

`FOR UPDATE` locks the rows it finds until the transaction ends. Now 255 holds succeeded in ten seconds, and
none was canceled. (In this test a hold lasted a tenth of a second, so the seats were free again.) Postgres gives the
[same advice](https://www.postgresql.org/docs/current/explicit-locking.html).

- **Cost:** none that we saw.

## Deep dive: an old release comes late

Rosa's hold ends and Iván takes the seat. Then her "give it back" arrives.

- **What breaks:** a release that names only the seat frees the one Iván holds now.
- **Fix:** a release names its order too. It frees a seat only `WHERE order_id = $1`.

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
- **Cost:** retry for minutes, not days. Processors forget old keys:
  [Stripe](https://docs.stripe.com/api/idempotent_requests) may remove one after 24
  hours, and the same key then makes a new charge.

See [charge a card once](../concepts/idempotent-payments.md).

## Deep dive: the fan taps twice

- **What breaks:** Rosa taps Pay twice. The first tap moves her seats to `paying`. The second finds no
  held seats and gets 409. Her page says that the hold has ended, while her card is being charged.
- **Fix:** the page makes a key of its own, and sends the same one with both taps. The server stores
  it with the attempt. The second tap finds attempt 1 and gets its answer.
- **Cost:** one more key to store.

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

The last three parts are easy to mix up:

| Guard               | Made by     | Stops                       |
| ------------------- | ----------- | --------------------------- |
| `9001-1`            | our service | a second charge at the bank |
| The key of the page | the browser | a wrong answer to a second tap |
| The receipt         | our service | a second set of tickets     |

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
  release them without asking, the fan may have paid for them.
- **What we have:** the name we sent with the charge, `9001-1`. The processor can look it
  up.
- **Fix:** a small program, the reconciler, looks every minute for payments with no answer. It asks
  the processor about each one by that name. A yes sells the seats, and a no puts them back to
  `held`.
- **And if the bank never heard of `9001-1`?** Our server stopped before the call went out. The
  reconciler sends the charge again with the same name.
- **Cost:** one more worker, and extra calls to the processor while it is
  struggling. Limit how many it makes at once.

The [payments lesson](payments.md) covers the reconciler in full.

## Deep dive: when to stop asking

- **What breaks:** the processor says "still working on it" for an hour, and good seats stay off sale.
- **Fix:** after 15 minutes the reconciler cancels the payment at the processor. It releases the
  seats when the cancellation is confirmed.
- **Cost:** seats can stay off sale for those 15 minutes.

## Deep dive: the processor cannot be reached

- **What breaks:** the cancellation gets no answer either, so the seats would wait forever.
- **Fix:** put them back on sale at 15 minutes anyway, and keep the payment on the reconciler's list. If
  a yes comes later, the fan gets the seats if they are still free, and the money back if they are not.
- **Cost:** now and then a fan who paid gets a refund and no seats.

## All the ways an order can go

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
  expired --> confirmed: late yes, seats still free
  expired --> refunded: late yes, seats gone
```

These are the states of an order. A seat has only four:

| The order is         | Its seats are                  |
| -------------------- | ------------------------------ |
| holding, failed      | held                           |
| paying               | paying                         |
| confirmed            | sold                           |
| expired, refunded    | free, or held by somebody else |

Check the diagram for one rule: every state that is not final has a way out on
time. A `failed` order is easy to forget. Without its arrow to `expired`, a fan
whose card was declined keeps the seats.

## Other designs that work

- **Keep holds in Redis.** A key per seat with a ten-minute expiry is fast and
  cleans itself up. The sale still goes to the database, so a seat's state now
  lives in two places. When Redis dies and its copy takes over, a hold can be lost. The database must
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

We built the booking path on Postgres. In one test, fans paid while the processor lost answers and
went away, and we killed one of four servers every 0.4 seconds. No seat was sold twice,
and every charge ended as tickets or a refund. The code, the results and the guesses the
numbers proved wrong are in the
[ticket booking experiment](../../../../experiments/ticket-booking/).

## Go further

[More on booking seats](../further/ticket-booking.md) shows a fan what is free after a
lost seat, stops one fan from holding a whole row, and sells many concerts at once.
