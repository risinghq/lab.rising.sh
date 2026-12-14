---
title: A festival sells its tickets
summary: Seven systems, one sale at ten o'clock. Most parts are sound alone. Find what breaks where they meet.
order: 2
brief: >-
  A festival sells its tickets on its own site. Fans wait for ten o'clock, choose a ticket, pay by
  card and get the ticket by mail. One page shows how many tickets are left.
scale:
  - { figure: 200 000, label: fans at ten o'clock }
  - { figure: 30 000, label: tickets }
  - { figure: "20", label: servers }
  - { figure: 1 000 a second, label: mails that the mail company takes }
concepts: [waiting-room, holds-with-expiry, queues-and-retries, per-node-caches, dependency-failure]
questions: [ticket-booking, rate-limiter, payments, notifications]
sections:
  - title: The door
    statements:
      - id: early-servers
        text: >-
          The extra servers start at 9:30. We do not wait for a rule that adds servers when the
          load rises.
        fine: >-
          The hour is known, and a new server needs minutes. The rush would be over before the rule
          helped.
      - id: waiting-room
        text: >-
          A waiting room gives each fan a place. It lets 500 fans a second into the shop.
        fine: >-
          The database sees a steady 500 a second, however many fans come. That number is ours to
          choose.
      - id: own-count
        text: >-
          A fan may send ten requests a minute. Each server counts the requests that it gets.
        fault: >-
          A fan's requests are spread over 20 servers, and each one counts from zero. One program
          gets up to 200 a minute.
        fix: >-
          Keep one count for each fan in Redis. All servers add to it in one step and read the
          result.
  - title: The number of tickets left
    statements:
      - id: second-old
        text: >-
          The page shows the number of tickets left. It may be a second old.
        fine: >-
          The number decides nothing. A fan gets a ticket only when the database says so.
      - id: all-count
        text: >-
          The number stays in Redis for one second. A request that finds it gone counts the free
          tickets in Postgres and puts the number back.
        fault: >-
          Thousands of requests arrive before the first count is back. All of them find nothing,
          and all of them count. It happens again every second, in the minutes when Postgres has to
          sell.
        fix: >-
          Let one request count, and give the others the old number until it is done.
  - title: Holding a ticket
    statements:
      - id: hold-it
        text: >-
          A hold is one update. The ticket becomes the fan's only if it is free or its last hold
          has run out.
        fine: >-
          The look and the write are one step. Two fans can press at once, and one of them gets it.
      - id: one-postgres
        text: >-
          All tickets live in one Postgres. A copy in another building confirms each write.
        fine: >-
          There are 30,000 rows and at most 500 holds a second. One machine does that, and splitting
          the tickets would only add faults.
  - title: Paying
    statements:
      - id: card-call
        text: >-
          We save the payment, call the card company with a key, and save the result. No transaction
          is open during the call.
        fine: >-
          A slow card company holds no connection of ours, and the key makes a second call safe.
      - id: sold-anyway
        text: >-
          A hold lasts ten minutes. When the card company says yes, the ticket becomes "sold" to
          this fan.
        fault: >-
          A fan who pays in the last seconds gets the yes after the hold has run out. By then the
          ticket may be held by another fan, or sold. Now two fans have paid for it.
        fix: >-
          Write "sold" only if the ticket is still held by this fan. If it is not, give the money
          back and say so. Before the call, make the hold long enough for the call.
  - title: The mail with the ticket
    statements:
      - id: then-queue
        text: >-
          After the sale is saved, the server puts a "send the ticket" job into the queue in Redis.
        fault: >-
          A server that dies between the two leaves a fan who has paid and never gets a ticket.
          Nothing in the system knows that a job is missing.
        fix: >-
          Write the job into a Postgres table in the same transaction as the sale. Workers read it
          from there.
      - id: after-yes
        text: >-
          A worker closes a job after the mail company has said yes. Each mail carries the id of
          its job.
        fine: >-
          A worker that dies too early causes a second try, and the mail company sees from the id
          that it has this mail.
      - id: one-queue
        text: >-
          All mails wait in one queue. At 9:55 it also gets the mail "We open in five minutes" for
          1.2 million readers.
        fault: >-
          At 1,000 mails a second those take 20 minutes. Every ticket bought in the first quarter
          of an hour waits behind them, and fans without a mail write to support or buy again.
        fix: >-
          Give tickets their own queue, and let the news use only what the tickets leave. Send news
          about ten o'clock an hour earlier.
  - title: When something stops
    statements:
      - id: same-second
        text: >-
          If a call from the app fails, the app tries again after exactly one second, up to five
          times.
        fault: >-
          After a short break all fans failed in the same second, so all of them come back in the
          same second. The servers fall again, five times in a row.
        fix: >-
          Wait a random time that doubles with each try, and let the servers refuse what is more
          than they can take.
      - id: close-the-door
        text: >-
          If Postgres is slow or away, the waiting room lets nobody in. Fans keep their place.
        fine: >-
          Nothing can be sold without Postgres. Fans who wait lose nothing, and the rush stays out
          of the machine that has to start again.
---

Each part here could pass a review of its own. The faults sit between two parts:
a hold and a payment, a sale and a mail, a cache and the database behind it. When
you review a whole platform, follow one ticket through all of it and ask at each
border what happens if one side is late or gone.
