---
title: Holds with an expiry
family: writes
summary: Reserve a scarce item for a while, release it when time runs out, and keep a slow payment or a late worker from selling it twice.
---

# Holds with an expiry

A fan picks two seats and has ten minutes to pay. For those ten minutes the
seats belong to that fan's hold. When the time runs out unpaid, they go back on
sale. The hold is a lock with a deadline, and every rule about it is a rule
about who owns the seat at a given moment.

## Take the hold in one conditional write

The hold succeeds only for seats that are free now. Free means never held, or
held with a deadline already past. Write it as one statement the store runs
alone:

```sql
WITH open_seats AS (
  SELECT seat_id FROM seats
  WHERE event_id = :e AND seat_id IN (:seats)
    AND (status = 'free' OR (status = 'held' AND held_until < now()))
  ORDER BY seat_id
  FOR UPDATE
)
UPDATE seats
SET status = 'held', hold_id = :h, held_until = now() + interval '10 minutes'
FROM open_seats
WHERE seats.event_id = :e AND seats.seat_id = open_seats.seat_id
```

If fewer rows change than seats were asked for, roll back and answer 409, naming
the seats that are gone. The fan gets all the seats or none. When two fans ask for
the same seat together, the database makes the second one wait for the first. It
then sees a held seat and changes nothing. See
[Atomic check-and-set](atomic-check-and-set.md) for why a read followed by a
write cannot do this.

`ORDER BY seat_id` makes every hold lock its seats in the same order. Without it, one
hold can have seat 7 and wait for 8 while another has 8 and waits for 7. The database
waits a second, then cancels one of them. In our test 64 connections wanted the same
40 seats for ten seconds. Locked in the order of the clicks, 2 holds succeeded. Locked
by number, 255 did.

## Expire lazily, clean up with a guarded worker

```mermaid
stateDiagram-v2
  [*] --> free
  free --> held: hold
  held --> free: deadline passes
  held --> sold: paid in time
  sold --> [*]
```

Treat a held seat whose deadline has passed as free everywhere a seat is read:
the hold statement above, the seat map and the confirm. Then correctness does
not depend on a worker running on time.

A worker still clears lapsed holds, so the seat map and reports stay tidy. Its
release must name the hold it means to release:

```sql
UPDATE seats SET status = 'free', hold_id = NULL
WHERE hold_id = :h AND status = 'held' AND held_until < now()
```

A release keyed only by seat would undo a newer hold on the same seat. That is
the failure when a crashed worker catches up after 25 minutes and frees a seat
that another fan held a second ago.

## Payment needs the seat past the deadline

A bank's extra check can take longer than the hold. If the charge succeeds at
11 minutes and the seat was resold at 10, the fan has paid for nothing. Pick
one of two answers and state its cost:

- **Move the seats to `paying` before the charge.** One transaction checks that
  the hold is this fan's and live, and moves its seats off sale until the
  processor answers. No paid fan loses a seat. The cost is seats locked for a
  slow payment, so `paying` needs its own bound (for example 15 minutes) and a
  reconciler that asks the processor about orders stuck there.
- **Keep the deadline and refund the loser.** The confirm checks that the seats
  are still this order's, or still free. If another fan took them, the charge
  is refunded and the fan told. Seats free up sooner, but some fans are charged
  and refunded.

With the first answer, the seat has one more state:

```mermaid
stateDiagram-v2
  [*] --> free
  free --> held: hold
  held --> free: deadline passes
  held --> paying: pay, while the hold is live
  paying --> sold: bank says yes
  paying --> held: bank says no
  paying --> free: payment cancelled
  sold --> [*]
```

The invariant holds either way: a seat has one owner at any moment. What
differs is who pays for a slow payment, the seat inventory or the fan.

The difference is large when the bank is slow. We sent a thousand fans with a
4-second hold to a bank that took up to 2 seconds. With the deadline kept, 276 paid
and were refunded. With `paying`, none were.

## What it costs

Every hold is a write transaction. Different seats are different rows, so the limit
is what the whole database can write, not one row. During an on-sale a [waiting room](waiting-room.md)
admits fans at the rate that path sustains.

## In the interview

Say what ends a hold when the buyer leaves, and what happens to a late payment.
"One conditional update takes the seat. A hold past its time counts as free, so no
job has to run on time. Before the charge, the seat moves to `paying`, and nobody
else can take it."
