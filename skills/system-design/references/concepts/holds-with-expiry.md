---
title: Hold a seat for ten minutes
family: writes
summary: Reserve a scarce item for a while, release it when time runs out, and keep a slow payment or a late worker from selling it twice.
---

# Hold a seat for ten minutes

A fan picks a seat and has ten minutes to pay. For that time nobody else can take it. If the fan does not
pay, it goes back on sale. This is called a hold.

## Take the seat in one step

```sql
UPDATE seats
SET status = 'held', hold_id = :h, held_until = now() + interval '10 minutes'
WHERE seat_id = :seat
  AND (status = 'free' OR (status = 'held' AND held_until < now()))
```

The statement checks and writes together. When two fans want the same seat, the database makes the second
one wait for the first. It then sees a held seat and changes no row, and that fan gets a 409. See
[check and write in one step](atomic-check-and-set.md).

## A late hold counts as free

Look at the last line of the statement. A seat whose time is over can be taken, although it still says
`held`. The seat map and the payment use the same rule.

So nothing depends on a job that frees the seats on time. You may still run one, to keep the table tidy.
It must name the hold that it ends:

```sql
UPDATE seats SET status = 'free', hold_id = NULL
WHERE hold_id = :h AND status = 'held' AND held_until < now()
```

> **Common mistake:** freeing by seat number. A job that wakes up late would then free a seat that
> another fan has just taken.

## A payment that takes too long

The fan presses Pay in minute 9, and the bank answers in minute 11.

**What breaks:** the hold ended in minute 10, and somebody else took the seat. The first fan has paid for
nothing.

**Fix:** before the charge, move the seat to a new state, `paying`. A seat in this state does not end
with the hold.

```mermaid
stateDiagram-v2
  [*] --> free
  free --> held: hold
  held --> free: time is over
  held --> paying: pay, in time
  paying --> sold: bank says yes
  paying --> held: bank says no
  paying --> free: payment canceled
  sold --> [*]
```

## A payment that never ends

**Cost of that fix:** a slow payment blocks the seat. So give `paying` its own limit, for example 15 minutes. Then
cancel the charge with the bank, and free the seat when the bank confirms that. If the bank cannot be
reached, free the seat anyway, and refund a yes that comes late.

**The other answer is a refund.** Let the hold end on time, and give the money back if the seat is gone.
Seats come back sooner, but some fans pay and get a refund instead of a seat. We tried it with short holds of 4
seconds, a bank that took up to 2, and a thousand fans who pressed Pay at a random moment. 276 of them
paid and were refunded. With `paying`, there were none.

> **A good place to stop the first time.** One step takes the seat, a late hold counts as free, and a
> payment keeps the seat.

## Several seats at once

A fan who asks for seats 7 and 8 wants both or none. So take them in one transaction. If one is gone, undo
the other.

## Two fans block each other

**What breaks:** one fan has 7 and waits for 8, while another has 8 and waits for 7. Neither can go on.
This is called a deadlock, and the database ends it by canceling one of them.

**Fix:** always lock the seats in the order of their numbers, before you change them:

```sql
SELECT seat_id FROM seats WHERE seat_id IN (7, 8)
ORDER BY seat_id FOR UPDATE;
```

Everybody then waits for the lower number first, and nobody holds what the other needs. In a test, 64 connections took and freed the same 40 seats for ten seconds. In the order of the clicks, 2 holds
succeeded. In the order of the numbers, 255 did.

## What it costs

Every hold is a write. When a popular sale opens, the whole database can become the limit. A
[waiting room](waiting-room.md) then lets fans in at the speed that it can take.

## In the interview

Say what ends a hold when the buyer leaves, and what happens to a late payment.
"One conditional update takes the seat. A hold past its time counts as free, so no
job has to run on time. Before the charge, the seat moves to `paying`, and nobody
else can take it."
