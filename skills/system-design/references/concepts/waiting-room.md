---
title: Waiting room
family: load
summary: When millions arrive for thousands of seats, let people in by a fair order, no faster than the seat database can work, and give every pass an end.
---

# Waiting room

Two million fans arrive in the first minutes for 50,000 seats. If they all
reach the booking service, the database runs out of connections. To
[hold a seat](holds-with-expiry.md) takes seconds, and whoever retries fastest wins. A waiting room in front of the
booking path takes the crowd instead.

## Size it from the question

Take the crowd from the question, not a smaller one that is easier to reason about. If two million fans
all come within two minutes, that is about 17,000 a second.

Then measure the seat store. In our test, one Postgres with 8 processors answered 99 of 100 holds within
50 ms at 5,000 fans a second. At 17,000, half of those who got a no waited 8 seconds or more for it.

So set two limits:

- **How many enter each second:** 5,000, because the store is quick at that rate.
- **How many are inside at once:** 50,000. The seats are enough for 25,000 orders of two, so about half of
  the people inside can get some. More would only wait for a no.

## Admit in a fair order

The sale opens at 10:00. Fans who arrived before get a random place in the line, so refreshing at 09:59
gives no edge. Later fans join at the end.

## Show a pass at the door

**What breaks:** a script skips the room and calls the booking service directly.

**Fix:** each fan who is let in gets a pass: a note that the room signs, so nobody else can write one. The
booking service checks the signature on every hold and payment, and does not ask the room each time.

```mermaid
flowchart LR
  F[Fans] --> W[Waiting room]
  W -->|signed pass| B[Booking service]
  B -->|checks pass| D[(Seat store)]
```

> **A good place to stop the first time.** The room lets fans in at the speed of the database, in a fair
> order, and each one shows a pass.

## Two million fans ask for their place

**What breaks:** if each fan asks every 5 seconds, that is 400,000 requests a second, and now the room
falls over.

**Fix:** give each fan their number once. Then publish one small file with the number that is let in now,
and serve it from a CDN. Every app reads the same file and does the subtraction itself. On a normal day the
number is always ahead, and nobody waits.

## Every pass ends

The room lets the next fan in when somebody leaves. So a pass belongs to one fan, and it ends in one of two
ways:

- The fan's last open order is paid or out of time. The booking service then tells the room.
- The pass itself runs out, for a fan who closed the tab.

If you free the place only when an order succeeds, each fan who gives up keeps a place, and the room slowly
stops letting anyone in.

Watch the longest line, how many are let in each second, and the longest wait.

## What it costs

Most fans see a queue before they see a seat, and many wait for nothing. Those who
get in have a booking page that works, and nobody passes them. Refusing the extra fans
is simpler, but then the one who retries fastest wins.

## In the interview

Compare the arrivals with what the booking path can take. "Two million fans in two
minutes are about 17,000 a second, for 50,000 seats. I let them in at the rate that
the database sustains. Each gets a signed pass that ends, so the next fan gets a
turn."
