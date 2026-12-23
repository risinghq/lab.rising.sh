---
title: Parcel tracking
summary: Couriers scan each parcel about a dozen times. The scans arrive late, twice and out of order, and the customer still wants to know where the parcel is.
---

# Worked example: parcel tracking

## The problem

A delivery company moves parcels from the sender to the customer's door.
Couriers and depots scan each parcel when they take it, move it or hand it
over. The customer opens a page with the parcel's number and sees where it is
and where it has been. They get a message when it is out for delivery and
when it arrives.

- Scale: 10 million parcels a day, about 12 scans each, 7,000 page opens a
  second at the evening peak, 90 days of history.
- Out of scope: routes and trucks, payment and labels, the courier's position
  on a map.

Four questions change the design. Ask them, then state the answer you assume:

- **Does the courier's scanner always have signal?** No. One courier day in twenty has an
  hour or more without it. The scanner, called a handheld, keeps its scans until it can send
  them.
- **Can a scan arrive twice?** Yes. A handheld that gets no answer sends
  again.
- **How old may the page be?** A few seconds.
- **May a customer get a message twice?** Rarely, yes. Losing one is worse.

## Functional requirements

- A courier or a depot sends scans of parcels, each with what happened, where
  and when.
- A customer sees the parcel's state now and every scan before it.
- A customer gets one message when the parcel is out for delivery and one
  when it arrives. A message that is already out of date is not sent.

## Non-functional requirements

- The page shows the state of the newest scan by the time it was made,
  whatever order the scans arrived in. Two scans made in the same minute
  still give one state.
- A scan sent twice counts once.
- The page opens in under 200 ms and may be a few seconds behind.
- No message is lost when the message service fails for a while.

Arithmetic:

- 10 million parcels × 12 scans is 120 million scans a day, about 1,400 a
  second on average. Couriers work in the day, so the peak is about three
  times that, some 4,000 a second.
- Page opens reach 7,000 a second. Each is one read by key.
- A scan row takes about 145 bytes with its two indexes. We measured it.
  120 million a day is 17 GB a day and 1.6 TB for 90 days. Old days can move to
  cheaper storage by date.

## Core entities

```mermaid
erDiagram
  PARCEL ||--o{ SCAN : "scanned in"
```

- **Scan:** scan id, parcel, what happened, where, scanned at, arrived at.
  Nothing changes a scan once it is stored.
- **Parcel:** number, state, and the time of the scan that set the state.

## API

- `POST /scans` takes a list of scans, each with the id the handheld made. It
  returns `204`. A scan id already stored is skipped, so a resend gets the same
  answer.
- `GET /parcels/{number}` returns the state and the scans in the order they
  were made.

## Design: start with one row for each parcel

The simplest table has one row for each parcel, with its state. Each scan that arrives
writes over the row. The page reads one row, and there is nothing else to run.

**What breaks:** a handheld without signal keeps a 9:00 scan until 9:40. By then the 9:30 scan has
arrived. The old scan writes over the newer one, and the page is wrong until the next scan. The
customer also has no history to look at, because there is only one row.

We replayed two weeks of real courier scans from Shanghai, 93,026 parcels. At the worst moment, 149
of them showed an old state.

## Design: keep every scan, once

**What is missing:** the scans themselves. Keep a row for each one.

**What breaks:** a handheld that gets no answer sends its scans again. In the same replay, 11,194
scans were then stored twice, and the customer would see each of them twice.

**Fix:** the handheld makes an id for each scan at the moment it scans. A resend carries the same
id. The id is the key of the table, and the insert skips one it already has. The service then does nothing more with that scan:

```sql
INSERT INTO scans (scan_id, parcel_id, kind, scanned_at, arrived_at)
VALUES (…)
ON CONFLICT (scan_id) DO NOTHING;
```

```mermaid
flowchart LR
  H[Handheld] -->|scans with ids| S[Scan service]
  S --> DB[(scans, parcels)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class DB new
```

## Design: the time of the scan decides the state

The parcel row still holds the state now. In the same transaction, it moves only to a scan that was
made later than the one it shows:

```sql
UPDATE parcels SET kind = $2, scanned_at = $3
WHERE parcel_id = $1
  AND scanned_at < $3;
```

The 9:00 scan that arrives after the one from 9:30 is stored with the others and leaves the state
alone.

**What still breaks:** many handhelds note only the minute. A courier can take a parcel and hand it over
in the same minute, and then neither scan is later.

**Fix:** give each step of the journey a number, so that "delivered" is larger than "out for delivery".
At equal times, the later step wins. The last line becomes:

```sql
  AND (scanned_at, kind) < ($3, $2);
```

The database compares the times first, and looks at `kind` only when they are equal.

In the same replay, no parcel was wrong and no scan was stored twice. The database took 5,710 scans a
second, and our peak is 4,000.

## Design: the page reads one row

The page can read every scan of the parcel and sort them. That is correct, but it
repeats the same work each time a customer opens the page.

**Fix:** the scan service keeps the finished list in the parcel row, as JSON. We call it the story. Each
new scan is added to it, and a page open reads one row by its key.

```mermaid
flowchart LR
  C[Customer] --> P[Page]
  P --> DB[(parcels: state and story)]
  S[Scan service] --> DB
  classDef new fill:#dbeafe,stroke:#2563eb
  class DB new
```

**Cost:** every scan is written a second time. That takes 40% more disk, so 90 days need about 2.2 TB
and not 1.6. A late scan changes the
story and still leaves the state alone.

> **Is it worth it?** Only a little. At 7,000 pages a second, both ways answered 99 of 100 pages in
> under 1 ms, and the story used 19% less of the processor. Reading the scans is a good answer too.

## Design: messages from an outbox

A scan says "out for delivery". Now the customer must get a message, through another company's
service.

**What breaks:** if the scan service calls it inside the request, both share their trouble. We
stopped the message service for 10 seconds. 5,000 messages were lost, and the courier at the
door waited up to 2 seconds for each scan.

**Fix:** a list of messages still to send, in our own database. It is called an outbox. If a scan
moves the state, the scan and its message go in one transaction. A small program, the relay, reads the rows, sends
them, and deletes the ones that went. A failed one is tried again after a wait.

```mermaid
flowchart LR
  S[Scan service] -->|scan + message, one transaction| DB[(scans, outbox)]
  R[Relay] --> DB
  R --> M[Message service]
  classDef new fill:#dbeafe,stroke:#2563eb
  class R new
```

| How the message goes    | Messages lost | 99 of 100 scans answered within |
| ----------------------- | ------------- | ------------------------------- |
| Send it during the scan | 5,000         | 2,010 ms                        |
| Write it to an outbox   | 0             | 5.31 ms                         |

**Cost:** one more program to run, and messages can go out late. The last one left 11.6 s after its
scan, once the service was back.

> **Common mistake:** "put an event on a queue" without saying how it gets
> there. Stored first and queued after, a crash between the two loses the
> message. The outbox writes the scan and the message in one transaction.

> **A good place to stop the first time.** The page is right, and no message is lost. Take the
> [drill](../quizzes/parcel-tracking.md). The deep dives
> below are about messages that come twice, and scans that come late.

## Deep dive: a message sent twice

- **What breaks:** a relay sends a message and dies before it deletes the
  row. The next relay finds the row and sends it again.
- **Fix:** the message carries the parcel and the scan. The message service,
  or the app on the phone, drops one it has seen.
- **Cost:** a short memory of recent messages on the receiving side.

## Deep dive: a handheld an hour late

- **What breaks:** the page shows "in the depot" while the parcel is already on the truck. The
  company does not know yet.
- **Fix:** nothing on the server. The page is right about what has arrived. When the late scans come,
  they join the story in their place, and the state moves only if one of them is newer.
- **Cost:** the customer sees an hour-old state.

## Deep dive: a message that comes too late

- **What breaks:** the "out for delivery" scan arrives after the "delivered" one. The customer already
  has the parcel, and now gets "it is on its way".
- **Fix:** the rule from the outbox, that only a scan which moves the state writes a message. The update
  tells us: it changed one row or none.
- **Cost:** this customer never gets the first message, and does not need it. The service that we built
  and measured leaves this check out.

## Other designs that work

- **A log of scans and a reader that builds the rows.** The scans go to a log
  such as Kafka, a list on disk that only grows and that many programs can read. A reader builds the parcel rows and the outbox from it. It
  is one more system to run. The scans can be read again from the log to
  rebuild the rows.
- **One shard per range of parcel numbers.** Past one database, split by
  parcel. Every scan and every read touches one parcel, so none crosses
  shards.

## Say it in a minute

"Every scan is stored once, keyed by the id the handheld made, so a resend is
skipped. The parcel row moves only to a scan made later than the one it
shows, so a late scan joins the story without moving the state back. The scan
service keeps the page's answer in that row, so a page open is one read by
key. A scan that moves the state puts its message into an outbox in the same transaction, and
a relay sends it and tries again, so an outage delays messages and loses
none. A relay that dies can send one twice, so the message carries the scan
and the phone drops a copy."

Now close the page and say it yourself.

## Built and measured

We built the scan service on Postgres 18 and replayed two weeks of courier
scans from LaDe (Cainiao, KDD 2023, CC BY-NC 4.0). The code, the results and the
guesses the numbers proved wrong are in the
[parcel tracking experiment](../../../../experiments/parcel-tracking/).
