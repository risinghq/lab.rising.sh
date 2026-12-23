---
title: Parcel tracking
summary: Keep every scan once, let the time of the scan decide the state, keep the page's answer in one row, and lose no message when a provider is down.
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

- **Does a handheld always have signal?** No. One courier day in twenty has an
  hour or more without it, and the handheld keeps its scans until it can send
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
  when it arrives.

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
  PARCEL ||--o{ OUTBOX : "message about"
```

- **Scan:** scan id, parcel, what happened, where, scanned at, arrived at.
  Nothing changes a scan once it is stored.
- **Parcel:** number, state, and the time of the scan that set the state.
- **Outbox:** a list of messages still to send. The last design shows why we need it.

## API

- `POST /scans` takes a list of scans, each with the id the handheld made. It
  returns `204`. A scan id already stored is skipped, so a resend gets the same
  answer.
- `GET /parcels/{number}` returns the state and the scans in the order they
  were made.

## Design: start with one row for each parcel

The simplest table has one row for each parcel, with its state. Each scan that arrives
writes over the row. The page reads one row, and there is nothing else to run.

We replayed 14 days of real courier scans in Shanghai, from the LaDe set Cainiao
published: 93,026 parcels and 558,156 scans. At the worst check, 149 parcels showed an
older state, 0.2% of them.

![Keeping only the last scan to arrive shows the wrong state](../../../../experiments/parcel-tracking/charts/wrong.svg)

Each one is a late scan. A handheld without signal keeps a 9:00 scan until 9:40, and
by then the 9:30 scan has arrived. The old scan writes over the newer one. The newer
one is gone, so nothing can put the parcel right until its next scan. The customer
also has no history to look at, because there is only one row.

## Design: every scan once, by its id

**What is missing:** the scans themselves. Keep a row for each one, and let the time
of the scan decide the state, not the time it arrived.

That alone is not enough. A handheld that gets no answer sends its scans again. In the
same replay 11,194 scans were then stored twice, and the customer would see each of
them twice in the parcel's history.

```mermaid
flowchart LR
  H[Handheld] -->|scans with ids| S[Scan service]
  S --> DB[(scans, parcels)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class DB new
```

The handheld makes the scan id when it scans, so a resend carries the same
id. The id is the key of `scans`, and the insert skips one it has. The parcel
row then moves only to a scan made later than the one it shows:

```sql
WITH fresh AS (
  INSERT INTO scans (scan_id, parcel_id, kind, scanned_at, arrived_at)
  SELECT * FROM unnest(...)
  ON CONFLICT (scan_id) DO NOTHING
  RETURNING parcel_id, kind, scanned_at
)
INSERT INTO parcels (parcel_id, kind, scanned_at)
SELECT DISTINCT ON (parcel_id) parcel_id, kind, scanned_at
FROM fresh ORDER BY parcel_id, scanned_at DESC, kind DESC
ON CONFLICT (parcel_id) DO UPDATE
  SET kind = excluded.kind, scanned_at = excluded.scanned_at
  WHERE (parcels.scanned_at, parcels.kind) < (excluded.scanned_at, excluded.kind);
```

A scan from 9:00 that arrives after one from 9:30 is stored with the others and leaves
the state alone.

Two scans can share a time. Many handhelds stamp only the minute, and a
courier can take a parcel and hand it over in the same minute. Then the time
alone decides nothing, and the state goes to whichever scan the database
stored last. The query breaks the tie with `kind`, a number for the step of the
journey: "delivered" is larger than "out for delivery", so it wins.

We replayed the same two weeks of scans each way. 20 times during the replay we
compared what each parcel showed with its newest scan. The last row of the table
belongs to the next section.

| How scans are kept                       | Parcels wrong at the worst check | Copies of a scan | Scans a second | Upload p99 | Megabytes |
| ---------------------------------------- | -------------------------------- | ---------------- | -------------- | ---------- | --------- |
| One row, the last scan to arrive wins    | 149                              | no history       | 6,210          | 3.68 ms    | 8         |
| Every scan as it arrives                 | 0                                | 11,194           | 5,766          | 7.51 ms    | 54        |
| Every scan once, the newest scan wins    | 0                                | 0                | 5,710          | 3.68 ms    | 81        |
| Every scan once, and the page kept ready | 0                                | 0                | 5,678          | 3.68 ms    | 113       |

Kept once by its id, with the time of the scan deciding, no parcel was wrong and no
scan was stored twice. The id and the time cost little: 5,710 scans a second against
5,766 with no checks at all.

## Design: the page reads one row

```mermaid
flowchart LR
  C[Customer] --> P[Page]
  P --> DB[(parcels: state and story)]
  S[Scan service] --> DB
  classDef new fill:#dbeafe,stroke:#2563eb
  class DB new
```

The page can read every scan of the parcel and sort them. That is correct, and it
repeats the same work each time a customer opens the page.

Instead, the scan service can keep the finished list in the parcel row, as JSON. We
call it the story. Each new scan is added to it in the same update, and a page open
reads one row by its key. A late scan now has to change the story and still leave the
state alone, so the update always runs, and a `CASE` in it guards the state.

We filled 2,000,000 parcels of six scans each and opened
7,000 random pages a second for 20 seconds, each path
twice.

| Page reads               | Pass | p50      | p99      | Cores | Errors |
| ------------------------ | ---- | -------- | -------- | ----- | ------ |
| Every scan of the parcel | 1    | 0.262 ms | 0.501 ms | 1.28  | 0      |
| The ready row            | 1    | 0.235 ms | 0.48 ms  | 1.07  | 0      |
| Every scan of the parcel | 2    | 0.262 ms | 0.622 ms | 1.29  | 0      |
| The ready row            | 2    | 0.235 ms | 0.523 ms | 1.04  | 0      |

![The ready row costs less at the same load](../../../../experiments/parcel-tracking/charts/reads.svg)

This test kept only the three columns the page needs. Every scan then takes 958 MB with its index, and the
ready rows take 529 MB. Both fit in the machine's
47 GB, so both passes read from memory and agree. In the second pass the
slowest page in a hundred took 0.622 ms from every scan and
0.523 ms from the ready row. The ready row used
1.04 cores against 1.29, 19% fewer.

The ready row is not free. Every scan is written a second time, so the replay took
113 MB instead of 81 MB.

At this load both work, so either is a good answer. We keep the ready row, because
pages are opened more often than parcels are scanned. If you would rather keep one
copy of each scan, read the scans, and add the ready row when reads grow.

A customer opens the same page again and again on delivery day. A cache of a
few seconds in front of the database answers those without a query, since the
page may be a few seconds behind. See
[caching reads](../concepts/read-through-caching.md).

## Design: messages from an outbox

```mermaid
flowchart LR
  S[Scan service] -->|scan + message, one transaction| DB[(scans, outbox)]
  R[Relay] --> DB
  R --> M[Message service]
  classDef new fill:#dbeafe,stroke:#2563eb
  class R new
```

The scan service could call the message service inside the request. When that
service is slow or down, the request waits, and a failed call is lost.
Instead the scan and a row in `outbox` go in one transaction. A relay takes a
batch of rows, hides them from other relays for a few seconds, sends them, and
deletes the ones that went. A failed one comes back after a wait.

We sent 500 delivery scans a second for 40 seconds
and stopped the message service for 10 seconds in the
middle.

| How the message goes    | Messages lost | Scan p99 | Longest delay of a message | Sent twice | Errors |
| ----------------------- | ------------- | -------- | -------------------------- | ---------- | ------ |
| Send it during the scan | 5,000         | 2,010 ms | 0.1 s                      | 0          | 0      |
| Write it to an outbox   | 0             | 5.31 ms  | 11.6 s                     | 0          | 0      |

![The outbox keeps every message through the outage](../../../../experiments/parcel-tracking/charts/tell.svg)

Sent during the scan, every message the stopped service did not take was
lost: 5,000 parcels whose customer never heard. The scan waited
for the message service too, up to the 2,000 ms it allows, so its p99
was 2,010 ms, and the courier at the door waits that long. With the
outbox, 0 messages were lost and the scan's p99 stayed at
5.31 ms. The last message went out 11.6 s after its scan,
once the service was back.

> **Common mistake:** "put an event on a queue" without saying how it gets
> there. Stored first and queued after, a crash between the two loses the
> message. The outbox writes the scan and the message in one transaction.

## Deep dive: a message sent twice

- **What breaks:** a relay sends a message and dies before it deletes the
  row. When its few seconds end, another relay sends it again.
- **Fix:** the message carries the parcel and the scan. The message service,
  or the app on the phone, drops one it has seen.
- **Cost:** a short memory of recent messages on the receiving side.

## Deep dive: a handheld an hour late

- **What breaks:** the page shows "in the depot" while the parcel is already
  on the truck. The company does not know yet.
- **Fix:** nothing on the server. The page is right about what has arrived.
  When the late scans come, they join the story in their place, and the state
  moves only if one of them is newer.
- **Cost:** the customer sees an hour-old state. A message sent on the late
  "out for delivery" scan arrives late too. Write the message only when the
  scan is the parcel's newest, so the customer never hears "on its way" after
  "delivered". Our build does not do this check.

## Other designs that work

- **A log of scans and a reader that builds the rows.** The scans go to a log
  such as Kafka. A reader builds the parcel rows and the outbox from it. It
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
key. The message goes into an outbox in the same transaction as the scan, and
a relay sends it and tries again, so an outage delays messages and loses
none. A relay that dies can send one twice, so the message carries the scan
and the phone drops a copy."

Now say it yourself in [the practice question](https://lab.rising.sh/problems/parcel-tracking/).

## Built and measured

We built the scan service on Postgres 18 and replayed two weeks of courier
scans from LaDe (Cainiao, KDD 2023, CC BY-NC 4.0). The code, the results and the
guesses the numbers proved wrong are in the
[parcel tracking experiment](../../../../experiments/parcel-tracking/).
