---
title: Parcel tracking
level: intermediate
summary: Couriers scan each parcel about a dozen times. The scans arrive late, twice and out of order, and the customer must still see one true story.
brief: >-
  A delivery company moves parcels from the sender to the customer's door.
  Each courier and each depot scans a parcel when it takes it, moves it or
  hands it over. The customer opens a page with the parcel's number and sees
  where it is and where it has been, and gets a message when it is out for
  delivery and when it arrives. Design the system that takes the scans and
  shows them.
scale:
  - figure: 10M
    label: parcels a day
  - figure: "12"
    label: scans on a usual journey
  - figure: 7,000
    label: page opens a second at the evening peak
  - figure: 1 in 20
    label: courier days with an hour or more out of signal
  - figure: 90 days
    label: of history kept for each parcel
functional:
  - A courier or a depot sends a scan of a parcel, with what happened and when.
  - A customer sees the parcel's state now and every scan before it.
  - A customer gets one message when the parcel is out for delivery and one when it arrives.
nonFunctional:
  - The page shows the state of the newest scan by the time it was made, whatever order the scans arrived in.
  - A scan sent twice counts once.
  - The page opens in under 200 ms, and may be a few seconds behind the scans.
  - No message is lost when the message service fails for a while.
outOfScope:
  - Routes, trucks and which depot a parcel goes to.
  - Payment and labels.
  - The map of the courier's position.
concepts:
  - unique-ids
  - queues-and-retries
  - read-through-caching
  - capacity-arithmetic
  - resource-apis
lesson: parcel-tracking
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the system must do, in three to five short sentences. Cover what
      a courier's handheld sends, what the customer sees on the page, and when
      the customer hears from you.
    points:
      - id: send-scan
        required: true
        text: A scan comes in from the handheld.
        ask: A courier picks a parcel up from a shop. What does their handheld send?
        answer: The parcel number, what happened (picked up, in the depot, out for delivery, delivered), where, and the time of the scan.
      - id: see-story
        required: true
        text: The customer sees the state and the story.
        ask: The customer opens the page. What do they see?
        answer: The state now, such as "out for delivery", and every scan before it with its time and place.
      - id: get-message
        required: true
        text: A message at the moments that matter.
        ask: When does the customer hear from you without opening the page?
        answer: One message when the parcel is out for delivery, and one when it is delivered.
  - kind: non-functional
    minutes: 3
    prompt: >-
      Say how well the system must work, with a number where you can. Cover what
      the page shows when scans arrive in the wrong order, what a scan that is
      sent twice may do, and how many scans and page opens a second there are.
    points:
      - id: scan-time-decides
        required: true
        text: The time of the scan decides, not the order it arrived in.
        ask: A handheld had no signal for an hour. "Delivered" arrives, then "loaded on the truck" from the morning. What does the page show?
        answer: Delivered. The page shows the newest scan by the time it was made. A late scan joins the story in its place and does not move the state back.
      - id: once
        required: true
        text: A scan sent twice counts once.
        ask: The handheld got no answer and sends the same scan again. What must not happen?
        answer: The story must not show the scan twice, and the customer must not get a second message.
        concept: unique-ids
      - id: numbers
        required: true
        text: The scans and the reads, in numbers.
        ask: How many scans a second come in, and how many page opens? Which is the load?
        answer: 10 million parcels × 12 scans is 120 million scans a day, about 1,400 a second and some 4,000 at the peak. Page opens reach 7,000 a second. Both are small for one database if each is one cheap statement.
        concept: capacity-arithmetic
      - id: no-lost-message
        required: false
        text: The message survives a failure.
        answer: If the message service is down for a minute, every message of that minute still goes once it is back.
  - kind: entities
    minutes: 2
    prompt: >-
      Name each thing the system must remember, and what it holds. Say if a
      stored scan ever changes, and what answers "where is it now".
    points:
      - id: scan-row
        required: true
        text: Every scan, kept as it came.
        ask: What do you store for one scan? Do you ever change it?
        answer: "Scan: scan id, parcel, what happened, where, scanned at, arrived at. A scan is never changed, only added."
      - id: parcel-row
        required: true
        text: One row for the parcel, worked out from the scans.
        ask: What answers "where is it now" without reading every scan?
        answer: "Parcel: number, state, time of the scan that set it. It moves only to a scan made later than the one it shows."
      - id: storage
        required: false
        text: The size of the story.
        answer: 120 million scans a day of about 145 bytes with the indexes is 17 GB a day, and 1.6 TB for 90 days. Old days can move to cheaper storage by date.
        concept: capacity-arithmetic
  - kind: api
    minutes: 3
    prompt: >-
      Give the call that takes a scan and the call that fills the customer's
      page, with what goes in and what comes back. Say what the first one
      answers when the same scan comes again.
    points:
      - id: scan-call
        required: true
        text: A write that can come twice.
        ask: Which call takes a scan, and what does it answer when the same scan comes again?
        answer: POST /scans takes a list of scans, each with the id the handheld gave it. It returns 204. A scan id it already has is skipped, and the answer is the same.
        concept: resource-apis
      - id: page-call
        required: true
        text: One read for the page.
        ask: Which call fills the customer's page?
        answer: GET /parcels/{number} returns the state and the scans in the order they were made.
        concept: resource-apis
  - kind: design
    title: Late scans and scans sent twice
    minutes: 5
    scenario: >-
      A courier's handheld loses signal at 9:00 and keeps its scans. At 10:00
      it sends them all at once, and it sends two of them again because no
      answer came. Meanwhile the depot scanned the same parcels.
    prompt: >-
      Follow the scans that arrive at 10:00. Say how the server knows a scan it
      already has, and what a scan from 9:00 does to a parcel that the depot
      scanned at 9:30.
    points:
      - id: id-from-handheld
        required: true
        text: The handheld gives each scan its id.
        ask: How does the server know the second copy is the same scan?
        answer: The handheld makes the scan id when it scans. The table has that id as its key, so the second insert finds it and does nothing.
        concept: unique-ids
      - id: move-forward-only
        required: true
        text: The parcel's state moves only forward in time.
        ask: The late scan from 9:00 arrives after the depot's from 9:30. How does the parcel row stay right?
        answer: The update sets the state only where the new scan was made later than the one the row shows. The 9:00 scan joins the story and leaves the state alone.
      - id: measured-wrong
        required: false
        text: Keeping only the last scan to arrive is wrong often.
        answer: Replaying two weeks of real courier scans, one row overwritten by each arrival showed the wrong state for 149 of 93,026 parcels at a check. Storing every scan as it arrived made 11,194 copies. Every scan once, ordered by its time, showed 0 wrong.
  - kind: design
    title: The evening rush
    minutes: 4
    scenario: >-
      At 19:00 people come home and open the page 7,000 times a second, for
      parcels spread over 20 million.
    prompt: >-
      Say what one page open reads, and how much of what is read fits in memory.
      Then set that against 7,000 opens a second.
    points:
      - id: ready-answer
        required: true
        text: The page reads one row, kept ready.
        ask: What does one page open read? How much of it is in memory?
        answer: The parcel row keeps the story the page shows, updated with each scan. A page open reads one row by its key, not a dozen scans. Two million rows of six scans take 529 MB, so 20 million rows of twelve scans still fit in memory.
      - id: measured-read
        required: false
        text: The ready row is cheaper.
        answer: At 7,000 opens a second over 2 million parcels held in memory, reading every scan took p99 0.622 ms and 1.29 cores. The ready row took p99 0.523 ms and 1.04 cores.
      - id: cache
        required: false
        text: A cache for the parcels everyone checks.
        answer: A customer opens the page again and again on delivery day. A cache of a few seconds answers those without the database, because the page may be a few seconds behind.
        concept: read-through-caching
  - kind: design
    title: The message service fails
    minutes: 5
    scenario: >-
      The service that sends messages to customers stops answering for ten
      seconds. "Out for delivery" scans keep coming.
    prompt: >-
      Follow one "out for delivery" scan to the customer's phone. Say where the
      message is kept in the meantime, who sends it, and what happens while the
      service is down.
    points:
      - id: outbox
        required: true
        text: The message is written with the scan.
        ask: Where is the message kept between the scan and the send?
        answer: The scan and a row in an outbox table go in one transaction. Either both are stored or neither is.
        concept: queues-and-retries
      - id: relay
        required: true
        text: A relay sends and tries again.
        ask: Who sends it, and what happens while the service is down?
        answer: A relay takes rows from the outbox, sends them, and deletes the ones that went. A failed one comes back after a wait. The scans are stored at the usual speed meanwhile.
        concept: queues-and-retries
      - id: measured-tell
        required: false
        text: Sending inside the request loses messages and slows scans.
        answer: In a ten-second outage, sending inside the request lost 5,000 messages and scans waited up to p99 2,010 ms. The outbox lost 0, and scans stayed at p99 5.31 ms.
      - id: twice-is-possible
        required: false
        text: The customer may get a message twice.
        answer: A relay that dies after sending and before deleting sends again. The message carries the parcel and scan, so the phone or the message service can drop a copy.
---

The **scan service** stores each scan once, by its id, and moves the parcel's
row only to a scan made later than the one it shows. The **page** reads that
row. A **relay** sends the messages written to the outbox with the scan.

```mermaid
flowchart LR
  H[Handheld] -->|scans, by id| S[Scan service]
  S --> DB[(Scans, parcels, outbox)]
  C[Customer] --> P[Page]
  P --> DB
  R[Relay] --> DB
  R --> M[Message service]
```

## The scans

`scans` has the scan id the handheld made as its key. A scan sent again hits
the key and is skipped. Nothing updates or deletes a scan.

## The parcel

`parcels` holds the state and the time of the scan that set it, and the story
the page shows. Every new scan joins the story. The state changes only when the new
scan was made later, so a late scan never moves it back.

## The messages

A scan that moves the state enters its message in the same transaction. The relay sends what the
outbox holds, deletes what went, and tries the rest again after a wait.

## Trade-offs

- The ready row is written on every scan, so a page open is one read. A scan
  costs a little more.
- The outbox sends at least once. A relay that dies between the send and the
  delete sends a message twice.
- A handheld out of signal can be late by an hour or more. The page is right about
  what the company knows, not about where the parcel is.
