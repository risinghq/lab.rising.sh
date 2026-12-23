---
title: Waiting room
family: load
summary: When millions arrive for thousands of seats, let people in by a fair order, no faster than the seat database can work, and give every pass an end.
---

# Waiting room

Two million fans arrive in the first minutes for 50,000 seats. If they all
reach the booking service, the database runs out of connections, holds take
seconds, and whoever retries fastest wins. A waiting room in front of the
booking path takes the crowd instead.

## Size it from the brief

Take the arrival figure from the problem, not a smaller one that is easier to
reason about. If two million fans open the page within five minutes, that is
about 7,000 new visitors a second on average. The start is worse: if all of them
come within two minutes, it is about 17,000 a second.

Then measure the seat store. One Postgres with 8 processors made about 10,000 holds a
second in our test. At 5,000 fans a second, 99 of 100 holds took under 50 ms. At
17,000, 99 of 100 holds took under 3 seconds, and half of the fans who got a no waited 8 seconds
or more for it. The waiting room holds the difference between the crowd and what the
store takes with ease.

## Admit in a fair order

```mermaid
flowchart LR
  F[Fans] --> W[Waiting room]
  W -->|signed pass, a few at a time| B[Booking service]
  W -->|position, wait estimate| F
  B -->|checks pass| D[(Seat store)]
```

- Fans who arrived before the start get a random order, so refreshing at 09:59
  gives no edge. Later fans join by arrival.
- Two numbers control the door: how many fans enter each second, and how many can
  be inside at once. Measure how fast the database can hold seats to choose both.
- The room signs a pass for each fan it lets in. The booking service checks the
  signature on every hold and payment, so it does not ask the room each time. It only
  tells the room when an order ends.
- Everyone else asks the room every few seconds for their place in the line and the time to wait. On a normal
  day the room lets everyone straight through.

## Every pass ends

The room lets the next fan in when somebody leaves. So a pass belongs to one fan, and it ends in one of two
ways:

- The fan's last open order is paid, refused or out of time.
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
