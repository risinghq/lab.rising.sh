---
title: Parcel tracking
summary: Two weeks of real courier scans replayed out of order and twice into four ways of storing them, and a message service that fails mid-run.
started: 2026-12-16
question: parcel-tracking
status: done
lesson: "Keep every scan once, and let the time of the scan decide the state. With one row where the last scan to arrive wins, 149 of 93,026 parcels showed an older state; kept once, 0 did."
---

## Brief

A parcel's scans come from handhelds that lose signal, so they reach the server
late, out of order and sometimes twice. Our drill on parcel tracking made
claims about what that does to the state a customer sees, what the tracking
page costs to read, and how a scan service should tell the customer. Nobody had
tried them. This experiment checks each one on Postgres with real courier
scans.

## Design

- Each scan carries an id that the handheld gave it. Storing it again with the
  same id does nothing.
- `scans` holds every scan once. `parcels` holds one row for each parcel: the
  newest scan by the time it was made, not by the time it arrived. When two
  scans share a time, the later step of the journey wins.
- The row can also keep the page's answer ready: the history the customer sees,
  updated with each scan.
- A scan that must reach the customer writes a row to `outbox` in the same
  transaction. A relay sends it, and sends it again until the message service
  takes it.

## Build

`src/` holds the scan service:

- `schema.sql`: the tables of the four ways to store scans, the outbox, and
  the tables the readers run reads.
- `ingest.ts`: the four ways to store one upload of scans.
- `server.ts`: the scan service. It tells the customer during the request, or
  through the outbox.
- `relay.ts`: sends what the outbox holds, with a lease on each batch.

`bench/` starts the database and runs the tests:

- `lab.ts`: starts Postgres on its own cores and downloads the scans.
- `journeys.ts`: joins the scans into parcel journeys and orders them as they
  reach the server.
- `push.ts`: a stand-in for the service that sends a message to the phone.
- `runs/`: one file for each test below.
- `chart.ts`: draws the charts from `results.json`.

`bun run measure` needs Postgres 18 on the path. It keeps its database in
`/var/tmp/parcel-tracking-bench`, and `BENCH_DIR` moves that folder. It writes
`results.json` and the charts.

```sh
cd experiments/parcel-tracking
bun run measure
```

The [lesson](../../skills/system-design/references/lessons/parcel-tracking.md)
goes through the design step by step, with diagrams.

## Data

- **Scans**: the pickups and deliveries of Shanghai in LaDe (Cainiao, KDD
  2023, CC BY-NC 4.0), 14 days from 5 June. LaDe has no trip between a
  pickup and a delivery, so each delivery takes the oldest free pickup made
  four hours or more before it, and two scans at a hub go between them. Each
  journey has six scans: ordered, picked up, at the hub, left the hub, out for
  delivery, delivered.
- **Uploads**: a handheld that has signal sends a scan 1 to 10 seconds after
  it is made. On 5% of courier days, the courier is out of signal for one hour
  of the working day and sends the scans when it returns. 2% of uploads get no
  answer and go again 30 seconds later.

## Measurements

We ran everything twice on one machine with an AMD EPYC 7B13, 24 cores and
47 GB of memory. The figures below are from the first sitting. The second
showed the same: one row left 149 parcels in an older state, the scan sent
during the request lost 5,000 messages, and the p99 of a page in the second
pass was 0.609 ms from every scan and
0.523 ms from the ready row.

| Claim in our first text | Measured |
| --- | --- |
| The time of the scan decides the state, not its arrival. | **Yes.** One row where the last arrival wins showed 149 parcels in an older state, every scan kept by its time 0. |
| An id from the scanner notices a scan sent twice. | **Yes.** Without it, 11,194 scans were stored twice. With it, 0 parcels were wrong. |
| Keep the finished answer for the readers. | **Yes.** 0.523 ms against 0.622 ms for the slowest page in a hundred, and 19% fewer cores. |
| An event on a queue keeps the message out of the request. | **Only with an outbox.** Sent during the scan, 5,000 messages were lost. Written to an outbox in the scan's transaction, 0. |

### Storing scans that arrive late and twice

14 days of scans, 558,156 of them, reached the server in 568,537 uploads.
241 uploads held the scans of an hour out of signal, and
11,194 scans came twice. 20 times during the replay
we compared what each parcel showed with its newest scan.

| How scans are kept | Parcels wrong at the worst check | Copies of a scan | Scans a second | Upload p99 | Megabytes |
| --- | --- | --- | --- | --- | --- |
| One row, the last scan to arrive wins | 149 | no history | 6,210 | 3.68 ms | 8 |
| Every scan as it arrives | 0 | 11,194 | 5,766 | 7.51 ms | 54 |
| Every scan once, the newest scan wins | 0 | 0 | 5,710 | 3.68 ms | 81 |
| Every scan once, and the page kept ready | 0 | 0 | 5,678 | 3.68 ms | 113 |

The 149 wrong parcels are 0.2% of all parcels.

![Only the newest scan may set the state](charts/wrong.svg)

The page kept ready was checked against the scans at the end:
0 parcels showed a history that differed from theirs.

### Reading parcel pages

2,000,000 parcels, 7,000 random pages a second for
20 seconds, each path twice. The scans take 958 MB with their index, and the ready
rows 529 MB. Both tables fit in memory, so the two passes agree.

| Page reads | Pass | p50 | p99 | Cores | Errors |
| --- | --- | --- | --- | --- | --- |
| Every scan of the parcel | 1 | 0.262 ms | 0.501 ms | 1.28 | 0 |
| The ready row | 1 | 0.235 ms | 0.48 ms | 1.07 | 0 |
| Every scan of the parcel | 2 | 0.262 ms | 0.622 ms | 1.29 | 0 |
| The ready row | 2 | 0.235 ms | 0.523 ms | 1.04 | 0 |

![A page kept ready is one row to read](charts/reads.svg)

### Telling the customer

500 delivery scans a second for 40 seconds. The
message service failed for 10 seconds in the middle, and
the scan service gave up on it after 2,000 ms.

| How the message goes | Messages lost | Scan p99 | Longest delay of a message | Sent twice | Errors |
| --- | --- | --- | --- | --- | --- |
| Send it during the scan | 5,000 | 2,010 ms | 0.1 s | 0 | 0 |
| Write it to an outbox | 0 | 5.31 ms | 11.6 s | 0 | 0 |

![An outbox loses no message when the sender fails](charts/tell.svg)

The relay sent 0 messages twice. A message is sent at
least once, so the app drops a second message for the same parcel and scan
time.

### What these numbers do not show

- The scans are from one city in two weeks of June. A holiday peak brings more
  scans a second than our replay.
- One Postgres on one machine holds everything. Split over several databases,
  the scans of one parcel must stay on one of them so its state is decided in
  one place.
- The message service is a stand-in that answers in a fixed time. A real push
  provider also refuses some messages for good, and those need a rule of their
  own.
