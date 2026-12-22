---
title: Order matching
summary: One real Nasdaq day replayed through a matching engine on one thread, against more threads, a database, a flushed log and a copy that takes over.
source: https://lab.rising.sh/practice/order-matching/
started: 2026-12-16
question: order-matching
status: done
lesson: "One thread matches a whole stock faster than any exchange needs, a log flushed in batches keeps the orders, and the time written on each order is the only clock that gives the same trades twice."
---

## Brief

A stock exchange takes orders to buy and sell and matches them. Our drill on
the stock exchange made claims about who trades first, how fast one thread
matches, what a database transaction per order costs, how a second computer
takes over after a crash, which clock decides when an order expires, and how
many prices a feed must send. Nobody had tried them. This experiment checks
each one on a real Nasdaq trading day.

## Design

- Each stock has one book: buy orders and sell orders, each sorted by price and
  then by arrival. An incoming order trades with the best price first, and
  at one price with the oldest order first.
- One thread owns a book. Stocks are split across threads; one stock never is.
- The engine writes every order to a journal before it tells the sender that
  the order is taken. Orders that arrive together are flushed together.
- A second process reads the journal over the network and keeps its own copy of
  the book. It takes over when it hears nothing from the first for 100 ms.
- An order's expiry uses the time written on the order, never the machine's
  clock.

## Build

`src/` holds the engine:

- `book.ts`: the book in flat typed arrays, with price-time priority.
- `itch.ts`: reads Nasdaq TotalView-ITCH 5.0 files.
- `orders.ts`: turns one stock's day into a stream of adds, takes and cancels,
  and checks our book against each of Nasdaq's trades.
- `stream.ts`: the stream as columns, saved to disk and shared between threads.
- `journal.ts`: the journal, flushed one order at a time or in batches.

`bench/` downloads the day and runs the tests:

- `lab.ts`: downloads the day, picks the busiest stocks and builds their
  streams.
- `durable/`: the engine with a journal, the copy that follows it, and the
  process that starts them.
- `runs/`: one file for each test below.
- `chart.ts`: draws the charts from `results.json`.

`bun run measure` needs Postgres 18 on the path and a machine with at least
three physical cores; the thread test runs up to eight threads. It downloads
the day from Nasdaq, 3.7 GB, and keeps it with the databases in
`/var/tmp/order-matching-bench`.
`BENCH_DIR` moves that folder and `ITCH_FILE` points at a day already on disk.
It writes `results.json` and the charts.

```sh
cd experiments/order-matching
bun run measure
```

The [lesson](../../skills/system-design/references/lessons/order-matching.md)
goes through the design step by step, with diagrams.

## Data

- **The day**: Nasdaq's TotalView-ITCH 5.0 sample for 30 July 2019,
  `07302019.NASDAQ_ITCH50.gz` from emi.nasdaq.com. It holds every order added,
  traded, replaced and canceled on Nasdaq that day: 276,789,789 messages for
  8,841 stocks. We download it when the bench runs and do not copy it into this
  repository.
- **Stocks**: the eight with the most messages: SPY, QQQ, IWM, URTY, TQQQ,
  AAPL, MSFT and MU.
- **Orders**: the feed shows an order that rests on the book, but not the order
  that trades with it. Trades against one side at one moment are read as one
  incoming order, a take. A replace is a cancel and a new add.

## Measurements

We ran everything twice on one machine with an AMD EPYC 7B13, 24 cores and
47 GB of memory, with Postgres 18. The figures below are from the first
sitting. The second agreed within a few percent, except where we say so.

| Claim in our first text | Measured |
| --- | --- |
| The best price trades first, and at one price the oldest order. | **Yes.** Our book picked the same orders and shares as Nasdaq in 126,502 of 126,673 takes. |
| One thread matches an order in under 10 µs. | **Yes.** 999 of 1,000 took under 1.05 µs, and a stock's whole day ran at 16 to 20 million events a second. |
| More threads on one book do not help. | **Yes.** Taking turns got slower with each thread. Racing traded wrong orders. |
| A database transaction per order reaches a few thousand orders a second. | **Partly.** 708 a second on one connection, 10,952 on 32. |
| Write each order to a log on two computers before matching, and a second computer takes over within a second. | **Yes.** It took over in about 100 ms and lost no confirmed order. |
| Reading the machine's clock for expiry gives different trades on each run. | **Yes.** 111 and 49 trades differed between two runs at the day's pace. |
| Prices go out as a feed; no person reads them all. | **Yes.** SPY's best price changed 1,213 times in its busiest second. |

### Who trades first

We replayed each stock's day through our book and, at every take, asked which
resting orders it would trade with. Then we compared with the orders Nasdaq
traded.

| Stock | Takes | Same orders and shares |
| --- | --- | --- |
| SPY | 25,116 | 25,116 |
| QQQ | 13,873 | 13,867 |
| IWM | 13,441 | 13,441 |
| URTY | 404 | 404 |
| TQQQ | 9,771 | 9,753 |
| AAPL | 36,083 | 35,996 |
| MSFT | 15,279 | 15,265 |
| MU | 12,706 | 12,660 |

In 171 of 126,673 takes (0.13%), Nasdaq traded newer orders at a price before
an older one we held at the same price. Each older order traded later at that
price, with all its shares. Most of these came in the first 20 seconds after
the 9:30 open. The feed does not say why Nasdaq moved them.

### One thread

Each stock's day ran three times on one thread, first all at once and then one
event at a time to time each event. An event is an add, a take or a cancel.

| Stock | Events | Book | Million events a second | Trades | 999 of 1,000 under |
| --- | --- | --- | --- | --- | --- |
| SPY | 2,201,056 | 53 MB | 18.67 / 17.89 / 18.14 | 55,538 | 930 ns |
| QQQ | 1,905,837 | 47 MB | 18.11 / 18.13 / 18.07 | 21,243 | 990 ns |
| IWM | 1,792,904 | 45 MB | 19.84 / 19.66 / 19.80 | 23,928 | 940 ns |
| URTY | 1,669,199 | 41 MB | 17.17 / 17.08 / 16.15 | 412 | 931 ns |
| TQQQ | 1,484,422 | 37 MB | 19.12 / 19.09 / 19.16 | 13,922 | 940 ns |
| AAPL | 1,333,808 | 33 MB | 16.72 / 16.60 / 16.55 | 59,210 | 970 ns |
| MSFT | 1,250,131 | 31 MB | 18.69 / 18.69 / 18.63 | 26,672 | 930 ns |
| MU | 1,204,255 | 30 MB | 19.83 / 19.49 / 20.12 | 25,168 | 1,050 ns |

Every round of a stock made the same trades in the same order. For SPY, half
the events took under 80 ns and 99 of 100 under 170 ns. Reading the clock
twice to time an event costs about 40 ns, and that is inside these figures.

![One thread matches more than 16 million orders a second](charts/speed.svg)

### More threads

SPY's day ran on one shared book with 1 to 8 threads. Racing threads each
take the next event and match it at once. Queued threads take turns with a
lock. Against them, each thread had stocks of its own, all eight shared out.

| Threads | Racing, million a second | Racing, wrong events | Queued, million a second | Own stocks, million a second |
| --- | --- | --- | --- | --- |
| 1 | 15.94 | 0 | 16.72 | 17.78 |
| 2 | 4.42 | 35,065 | 5.35 | 36.15 |
| 4 | 2.57 | 76,655 | 2.95 | 61.02 |
| 8 | 1.75 | 122,184 | 1.88 | 79.32 |

A wrong event traded other shares than it did on one thread. In the second
sitting racing got 36,218, 78,240 and 127,422 wrong, and eight threads with
their own stocks ran at 72.45 million a second.

![More threads on one book give wrong trades or no speed](charts/threads.svg)

### A database

Each of SPY's first 100,000 events went to Postgres as one transaction, which
wrote the order and its trades.

| Connections | Orders a second | Commit, half / 99 of 100 / 999 of 1,000 |
| --- | --- | --- |
| 1 | 708 | 1.39 / 1.96 / 6.6 ms |
| 8 | 3,180 | 2.49 / 3.52 / 8.37 ms |
| 32 | 10,952 | 2.77 / 4.87 / 7.68 ms |

The second sitting reached 727, 3,256 and 11,397 orders a second.

### A log

The engine wrote each of SPY's orders to the journal and flushed it to disk
before it confirmed the order. We ran each way as fast as it went, and then
with 100,000 orders arriving each second to time the confirmations.

| Way | Orders | Orders a second | Confirm at 100,000 a second, half / 99 of 100 / 999 of 1,000 |
| --- | --- | --- | --- |
| A flush for each order | 10,000 | 403 | |
| One flush for the orders that arrived together | 500,000 | 1,142,091 | 4.19 / 6.74 / 11.8 ms |
| The same, and a copy holds each order before it is confirmed | 500,000 | 568,673 | 10.6 / 13.5 / 19.9 ms |

A flush for each order could not keep up with 100,000 a second, so it has no
confirmation times. The second sitting reached 400, 1,045,876 and 581,715 a
second.

![A log that flushes orders together keeps 104 times as many as a database](charts/durable.svg)

### The copy takes over

The engine and its copy matched SPY at 100,000 orders a second. After 3
seconds we killed the engine with SIGKILL and timed how long the copy took to
take over.

| Round | Took over after | Confirmed to senders | Held by the copy | Confirmed and lost | Same trades |
| --- | --- | --- | --- | --- | --- |
| 1 | 100.5 ms | 299,085 | 300,026 | 0 | yes |
| 2 | 100.9 ms | 299,115 | 300,014 | 0 | yes |
| 3 | 101.0 ms | 299,131 | 300,014 | 0 | yes |

The 100 ms is the silence we chose before the copy takes over. The copy held
about 900 orders that the engine never confirmed; their senders would not know
if they had traded. The second sitting took over in 100.1 to 100.5 ms and also
lost nothing.

### The clock that expires orders

We took SPY's 60 seconds from 10:00, 11,388 events. Each of the 4,319 orders
Nasdaq deleted in that minute instead expired on its own at the same moment.
The engine read a clock to know when. We compared each run with a first run on
the time written on each order.

| Clock | Run | Expired | Events that traded differently |
| --- | --- | --- | --- |
| Time written on the order | 1 | 4,319 | 0 |
| Time written on the order | 2 | 4,319 | 0 |
| Machine clock, at the day's pace | 1 | 4,318 | 111 |
| Machine clock, at the day's pace | 2 | 4,318 | 49 |
| Machine clock, as fast as it goes | 1 | 0 | 1,626 |

As fast as it goes, the minute ran in far less than a minute of the machine's
clock, so no order expired. The second sitting's runs at the day's pace
differed by 49 and 50.

![Only the time written on each order gives the same trades every run](charts/clock.svg)

### The price feed

We counted each change of a stock's best buy or sell price, or of the shares at
it. Each change is a message a feed must send.

| Stock | Changes in the day | Seconds with a change | Half of those seconds under | 99 of 100 under | Busiest second |
| --- | --- | --- | --- | --- | --- |
| SPY | 1,221,190 | 31,979 | 18 | 234 | 1,213 |
| QQQ | 1,117,884 | 37,703 | 13 | 196 | 1,005 |
| IWM | 1,011,448 | 33,862 | 13 | 193 | 834 |
| URTY | 1,099,785 | 20,420 | 35 | 191 | 213 |
| TQQQ | 794,388 | 34,535 | 10 | 156 | 497 |
| AAPL | 504,690 | 27,185 | 12 | 95 | 728 |
| MSFT | 546,347 | 22,725 | 13 | 138 | 857 |
| MU | 649,113 | 22,286 | 14 | 206 | 862 |

### What these numbers do not show

- The orders came from a file, not from a network. A real engine also reads
  and checks each order, and that costs more than the match.
- The engine and its copy ran on one machine, so the copy's confirmations hold
  no network round trip. Across two data centres, add it.
- We picked the 100 ms silence. A shorter one takes over sooner and takes over
  by mistake more often when the network stalls.
- The feed shows the orders that rest on the book, so the takes are read back
  from trades. Orders that traded nothing and left at once are not in it.
