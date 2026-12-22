---
title: Hotel booking
summary: Guests racing for the last rooms of a kind across several nights, searches moved to a streaming copy, and a real city hotel's bookings replayed to see what overbooking gains and costs.
source: https://lab.rising.sh/practice/hotel-booking/
started: 2026-12-16
question: hotel-booking
status: done
lesson: "Only a check in the database stops a double sale, nights taken in date order cannot deadlock, and searches belong on a copy a few milliseconds behind."
---

## Brief

A hotel sells a kind of room for a range of nights, not one seat. Our drill on
hotel booking made claims about how two guests can both get the last room, how
locks taken night by night can deadlock, what searches cost the database that
takes the bookings, and why hotels sell more rooms than they have. Nobody had
tried them. This experiment checks each one on Postgres and on a real hotel's
bookings.

## Design

- Guests book a kind of room, such as a double in one hotel, and not a room
  number. The desk gives out the room on arrival.
- `inventory` holds one row for each kind of room and night: how many rooms
  there are and how many are sold. A check in the table refuses a row with
  more sold than rooms.
- A booking adds one to every night of the stay, in one transaction.
- Searches read the same rows, either on the primary or on a copy that streams
  its changes from the primary.

## Build

`src/` holds the store:

- `schema.sql`: hotels, kinds of room, the nights of each kind and bookings.
- `booking.ts`: four ways to book a stay, and the search.
- `overbooking.ts`: reads the hotel's bookings and replays them against a room
  count.

`bench/` starts the databases and runs the tests:

- `lab.ts`: starts a Postgres primary and a copy, fills them, and downloads
  the hotel's bookings.
- `run-guests.ts`: one process of guests that book or search.
- `runs/`: one file for each test below.
- `chart.ts`: draws the charts from `results.json`.

`bun run measure` needs Postgres 18 on the path and a machine with at least
three free cores. It keeps its databases in `/var/tmp/hotel-booking-bench`, and
`BENCH_DIR` moves that folder. It writes `results.json` and the charts.

```sh
cd experiments/hotel-booking
bun run measure
```

The [lesson](../../skills/system-design/references/lessons/hotel-booking.md)
goes through the design step by step, with diagrams.

## Data

- **Hotels**: 100 cities of 50 hotels, each with 4 kinds of room, for 365
  nights. That is 7.3 million rows of `inventory`.
- **The race**: one kind of room with 20 rooms. 64 guests at once ask for
  random stays of up to 7 nights inside its first 14 nights, until each has
  heard "full" five times in a row.
- **Real bookings**: the City Hotel in the hotel bookings of Antonio, Almeida
  and Nunes (Data in Brief, 2019, CC BY 4.0), as TidyTuesday serves them. It
  holds every booking the hotel took from July 2015 to August 2017, with the
  day each was canceled and whether the guest came.

## Measurements

We ran everything twice on one machine with an AMD EPYC 7B13, 24 cores and
47 GB of memory, with Postgres 18. The figures below are from the first
sitting. The second agreed within a few percent, except where we say so.

| Claim in our first text | Measured |
| --- | --- |
| Reading the count, then writing it, lets two guests get the last room. | **Yes.** It oversold in all 20 rounds. |
| A check in the table stops the double sale. | **Yes.** It refused 1,546 writes and nothing was oversold. |
| Locks taken night by night in any order deadlock. | **Yes.** 7,746 deadlocks in 20 rounds. |
| Taking the nights in date order prevents it. | **Yes.** No deadlock. |
| A copy for the searches is a few seconds old. | **Wrong.** Half the time it was under 16 ms behind, and never 0.33 s. |
| Searches on the primary slow the bookings. | **Partly.** In the first sitting, barely. In the second, 99 of 100 bookings took up to 355 ms. |
| A little overbooking fills rooms that guests cancel late. | **Yes.** 1% more filled 860 room-nights and sent guests away for 47. |

### Racing for the last rooms

One kind of room had 20 rooms over 14 nights, 280 room-nights. 64 guests asked
for stays of up to 7 nights at once, 20 times. Over the 20 rounds there were
5,600 room-nights to sell.

| Way to book | Booked | Room-nights sold | Oversold | Refused by the check | Deadlocks | 99 of 100 under |
| --- | --- | --- | --- | --- | --- | --- |
| read then write, no check | 3,077 | 10,651 | 5,144 | 0 | 0 | 240 ms |
| read then write, check | 2,387 | 5,374 | 0 | 1,546 | 0 | 140 ms |
| night by night, any order | 899 | 1,903 | 0 | 0 | 7,746 | 134 s |
| night by night, date order | 2,287 | 5,283 | 0 | 0 | 0 | 251 ms |
| one statement | 2,280 | 5,271 | 0 | 0 | 0 | 194 ms |

![Only a guard in the database stops the double sale](charts/oversold.svg)

![Taking the nights in date order ends the deadlocks](charts/deadlocks.svg)

Each guest retried a deadlock three times and then gave up; 1,698 gave up. No
guest in that case ever heard "full". Every round ran to our two-minute limit,
so the 20 rounds took 3,824 s against about 6 s for the others, and its 134 s
is that limit. The second sitting had 7,606 deadlocks.

### Searches on the primary or on a copy

Guests made 500 bookings a second on the primary for 15 seconds. Then 32
connections searched, first on the primary and then on the copy, and one search
in ten booked its first result.

| Searches go to | Primary cores | Copy cores | Booking, half / 99 of 100 | Searches a second | Search, half / 99 of 100 | Copy behind, half / 99 of 100 / longest |
| --- | --- | --- | --- | --- | --- | --- |
| nowhere | 0.14 | 0.05 | 4.6 / 13 ms | | | 16 / 207 / 305 ms |
| the primary | 6.03 | 0.10 | 5.2 / 17 ms | 4,585 | 5.8 / 13 ms | 9 / 211 / 312 ms |
| the copy | 0.35 | 7.91 | 2.7 / 16 ms | 4,500 | 5.8 / 20 ms | 8 / 225 / 312 ms |

![Searches on a copy leave the primary to bookings](charts/search.svg)

Of 6,741 bookings made from a search on the copy, none found its room gone. On
the primary, 1 of 6,901 did. In the second sitting the searches on the primary
took 2.87 cores, and 99 of 100 bookings took up to 355 ms; on the copy they
took up to 5.7 ms. The copy was 326 ms behind at its longest.

### Overbooking a real hotel

The City Hotel took 78,999 bookings. 32,170 were canceled and 909 guests never
came. Half of the cancellations came 58 days or more before the stay, a quarter
came 20 days ahead or less, and 996 came a day ahead or less. We replayed them in order
against a room count and took a booking only while the night held fewer than
the rooms plus the share.

| Sold past the rooms | 200 rooms: slept | More than at 0 | Sent away | 180 rooms: slept | More than at 0 | Sent away |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | 124,756 | 0 | 0 | 115,041 | 0 | 0 |
| 1% | 125,616 | 860 | 47 | 115,520 | 479 | 18 |
| 2% | 126,297 | 1,541 | 232 | 116,352 | 1,311 | 175 |
| 3% | 126,801 | 2,045 | 556 | 116,981 | 1,940 | 536 |
| 5% | 127,593 | 2,837 | 1,497 | 117,808 | 2,767 | 1,629 |
| 10% | 128,564 | 3,808 | 4,141 | 119,066 | 4,025 | 4,716 |
| 20% | 129,052 | 4,296 | 5,954 | 120,129 | 5,088 | 11,242 |

All figures are room-nights. The replay gave the same numbers in both sittings.

![A little overbooking sells empty rooms; more sends guests away](charts/overbooking.svg)

### What these numbers do not show

- The race used one kind of room. A real hotel spreads guests over many kinds
  and dates, so it deadlocks and oversells less often, but in the same way.
- Primary and copy ran on one machine, so the copy's lag holds no network.
  Across two data centres, add the round trip.
- The replay does not price a guest sent away or an empty room, so it cannot
  say which share pays.
- A guest who never came holds a room in the count until the night, but sleeps
  nowhere. The 909 no-shows neither fill a room nor are sent away.
