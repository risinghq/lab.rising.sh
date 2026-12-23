---
title: Order matching
summary: Give each stock's book to one thread, write every order to a log that a second computer follows, and make the copy decide the same trades.
---

# Worked example: order matching

## The problem

A stock exchange takes orders to buy and sell shares at a price, and matches
them. An order that finds no match waits on the stock's book until a match
comes or its owner cancels it. Traders hear about every trade they make, and
screens everywhere show the best prices. Design the engine that matches the
orders and the way it survives a crash.

- Scale: 9,000 stocks. The busiest stock gets about 2 million orders, trades
  and cancels in a day, and 100,000 orders a second at the open.
- Out of scope: accounts, money and who owns which shares after a trade;
  opening and closing auctions; order types beyond a price limit.

Four questions change the design. Ask them, then state the answer you assume:

- **Who trades first?** The best price, and at one price the oldest order.
  Every order, every time.
- **When is an order taken?** When the trader gets a confirmation. A confirmed
  order may never be lost.
- **How long may trading stop after a crash?** Under a second.
- **Who reads the prices?** Screens for people, and firms that trade on every
  change. They want different things.

## Functional requirements

- A trader places an order to buy or sell a number of shares of one stock at a
  price or better.
- A trader cancels an order that has not traded yet, or gives it a time when it ends.
- Both traders hear about each trade, with the shares and the price.
- Anyone can follow the best buy and sell prices of a stock.

## Non-functional requirements

- The best price trades first, and at one price the oldest order.
- An order is confirmed within 20 ms, also when a copy must hold it first.
- No confirmed order is lost if a computer dies, and trading goes on within a
  second.
- The same orders give the same trades every time.

Arithmetic:

- 100,000 orders a second on one stock is 10 µs for each order. That is the
  whole budget for one stock, too little to wait for a disk each time. More threads
  do not help, because the orders of one stock are matched one after another.
- On 30 July 2019 Nasdaq's busiest stock, SPY, had 2.2 million adds, takes
  (a new order trades with a waiting one) and cancels. Its book for the whole day took 53 MB in our build. Every book
  fits in the memory of one machine.

## Core entities

```mermaid
erDiagram
  STOCK ||--|| BOOK : has
  BOOK ||--o{ ORDER : "waiting, by price then age"
  ORDER ||--o{ TRADE : makes
  TRADER ||--o{ ORDER : places
```

- **Order:** id, trader, stock, buy or sell, price, shares left, and the
  sequence number that gives its place in the line.
- **Book:** for one stock, the buy orders from the highest price down and the
  sell orders from the lowest up. At each price the orders wait in a line,
  oldest first.
- **Trade:** stock, the two orders, shares, price and sequence number.

## API

- `POST /orders` takes the stock, the side, the price and the shares. It
  returns `201` with the order id and its sequence number once the order is in
  the log.
- `DELETE /orders/{id}` returns `200` with the shares it took off the book. A
  cancel can lose the race with a trade, so 0 is a normal answer.
- Trades and prices go out over a long-lived connection, each with its
  sequence number, so a client sees a gap and asks for what it missed.

The trader comes from the session, never from the body.

## Design: one thread for each book

```mermaid
flowchart LR
  T[Trader] --> G[Gateway]
  G --> E[Engine: one thread per book]
  E -->|confirmations, trades| G
  classDef new fill:#dbeafe,stroke:#2563eb
  class E new
```

The gateway checks each order and hands it to the thread that owns the
stock's book. That thread keeps the book in memory and takes the orders one by
one. Nothing else touches the book, so nothing locks.

The match itself is a short loop. It walks the other side from its best price,
and at each price takes the waiting orders from the oldest:

```ts
while (shares > 0 && bestPriceAllows(price)) {
  const resting = oldestAtBestPrice();
  const traded = Math.min(shares, sharesOf(resting));
  trade(resting, traded);
  shares -= traded;
}
if (shares > 0) rest(order, shares);
```

We replayed a real day of Nasdaq, every order of the eight busiest stocks,
through a book like this, written in TypeScript on Bun. First we checked the
rule. Nasdaq's feed shows each trade and the waiting order it hit. At each
take we asked our book which orders it would trade with. In 126,502 of
126,673 takes it picked the same orders and the same shares as Nasdaq.

In the other 171, Nasdaq traded newer orders at a price before an older one we
held at that price. Each older order traded later, with all its shares. Most
came in the first 20 seconds after the open. The feed does not say why Nasdaq
moved them, so we cannot tell you.

Then the speed. Each stock's day ran three times on one thread.

| Stock | Events    | Book  | Million events a second | 999 of 1,000 under |
| ----- | --------- | ----- | ----------------------- | ------------------ |
| SPY   | 2,201,056 | 53 MB | 18.67 / 17.89 / 18.14   | 930 ns             |
| QQQ   | 1,905,837 | 47 MB | 18.11 / 18.13 / 18.07   | 990 ns             |
| AAPL  | 1,333,808 | 33 MB | 16.72 / 16.60 / 16.55   | 970 ns             |
| MU    | 1,204,255 | 30 MB | 19.83 / 19.49 / 20.12   | 1,050 ns           |

![One thread matches more than 16 million orders a second](../../../../experiments/order-matching/charts/speed.svg)

All eight stocks ran between 16 and 20 million events a second. For SPY, half
the events took under 80 ns. Every round of a stock made the same trades in
the same order. The budget was 10 µs. 999 of 1,000 events took about 1 µs or
less, a tenth of it.

## Design: more threads on one book

The tempting fix for a busy stock is more threads. We ran SPY's day on one
shared book with 1 to 8 threads, two ways. Racing threads each took the next
event and matched it at once. Queued threads took turns with a lock. Against
both, each thread got whole stocks of its own, the eight stocks shared out.

| Threads | Racing, million a second | Racing, wrong events | Taking turns, million a second | Own stocks, million a second |
| ------- | ------------------------ | -------------------- | ------------------------------ | ---------------------------- |
| 1       | 15.94                    | 0                    | 16.72                          | 17.78                        |
| 2       | 4.42                     | 35,065               | 5.35                           | 36.15                        |
| 4       | 2.57                     | 76,655               | 2.95                           | 61.02                        |
| 8       | 1.75                     | 122,184              | 1.88                           | 79.32                        |

![More threads on one book give wrong trades or no speed](../../../../experiments/order-matching/charts/threads.svg)

A wrong event traded other shares than it did on one thread. Racing traded
the wrong orders and got slower too. Taking turns traded right and got slower
with every thread, because the threads spent their time passing the lock.
Four were more than five times slower than one.

Stocks with their own threads added speed. Eight threads matched 79 million
events a second in one sitting and 72 million in the other. The way to use
more cores is more stocks per machine, never more threads per stock.

> **Common mistake:** saying that threads on one book only wait for the lock
> one after the other, so they cost nothing. They also lose time passing it,
> and that cost grows with each thread.

See [hot counters](../concepts/hot-counters.md) for the same choice on a
single counter.

## Design: not a database per order

A database would keep the orders safe. It is the first thing many people
reach for. We sent each of SPY's first 100,000 events to Postgres 18 as one
transaction, which wrote the order and its trades.

| Connections | Orders a second | Commit, half / 99 of 100 / 999 of 1,000 |
| ----------- | --------------- | --------------------------------------- |
| 1           | 708             | 1.39 / 1.96 / 6.6 ms                    |
| 8           | 3,180           | 2.49 / 3.52 / 8.37 ms                   |
| 32          | 10,952          | 2.77 / 4.87 / 7.68 ms                   |

The rate grew with connections. But many connections on one book bring back the question of
who matches first, and 10,952 is a tenth of the open.

> **Common mistake:** guessing that a transaction for each order reaches a few
> thousand a second. One connection reached 708, and it took 32 to pass ten
> thousand.

## Design: a log before the confirmation

```mermaid
flowchart LR
  T[Trader] --> G[Gateway]
  G --> E[Engine]
  E -->|1. append| L[(Log on disk)]
  L -->|2. flushed| E
  E -->|3. confirm| G
  classDef new fill:#dbeafe,stroke:#2563eb
  class L new
```

The engine keeps what it needs from a database: a record on disk of every
order, in order. It appends each order to a log and confirms it only once the
log is flushed. The book itself needs no disk, because the log rebuilds it.

A flush for each order is the slow part. The trick is that a flush takes every
order that arrived while the one before it ran:

```ts
const end = Math.min(received, durable + batch);
await file.write(bytes, durable * RECORD, (end - durable) * RECORD);
await file.datasync();
durable = end;
confirmUpTo(end);
```

We ran the engine on SPY's orders as fast as it went, and then with 100,000
orders arriving each second to time the confirmations.

| Way                                            | Orders a second | Confirm at 100,000 a second, half / 99 of 100 / 999 of 1,000 |
| ---------------------------------------------- | --------------- | ------------------------------------------------------------ |
| A flush for each order                         | 403             | could not keep up                                            |
| One flush for the orders that arrived together | 1,142,091       | 4.19 / 6.74 / 11.8 ms                                        |

![A log that flushes orders together keeps 104 times as many as a database](../../../../experiments/order-matching/charts/durable.svg)

The same disk took 403 orders a second one at a time and over a million
together. At the open's pace, 99 of 100 orders were confirmed in under 7 ms.

## Design: a second computer follows the log

```mermaid
flowchart LR
  G[Gateway] --> E[Engine]
  E --> L[(Log)]
  L -->|streamed| C[Copy engine]
  C -->|holds it| E
  E -->|confirm| G
  classDef new fill:#dbeafe,stroke:#2563eb
  class C new
```

A log on one disk dies with that disk. A second computer reads the log as it
is written and matches the same orders on its own book. The engine confirms an
order only once the copy holds it too. When the copy hears nothing from the
engine for 100 ms, it takes over.

When the copy dies instead, the engine must choose: stop confirming, or go on with
one log. So we would run two copies and wait for the first to answer, and start a
new copy at once after a takeover. We built one copy.

Waiting for the copy cost half the rate, to 568,673 orders a second, and
confirmed 99 of 100 in 13.5 ms at the open's pace. Engine and copy ran on one
machine, so a network between them adds its round trip.

Then we killed the engine. The engine and its copy matched SPY at 100,000
orders a second, and after 3 seconds we sent the engine a SIGKILL.

| Round | Took over after | Confirmed to traders | Held by the copy | Confirmed and lost | Same trades |
| ----- | --------------- | -------------------- | ---------------- | ------------------ | ----------- |
| 1     | 100.5 ms        | 299,085              | 300,026          | 0                  | yes         |
| 2     | 100.9 ms        | 299,115              | 300,014          | 0                  | yes         |
| 3     | 101.0 ms        | 299,131              | 300,014          | 0                  | yes         |

The 100 ms is the silence we chose. The copy held about 900 orders that the
engine never confirmed. Their traders do not know if those orders traded, so
the copy must tell them when it takes over. The requirement was trading again
within a second, and the copy needed a tenth of one.

The silence trades speed for safety. If the network stalls for longer than
100 ms, the copy takes over while the engine still runs, and two engines
confirm orders. A fence stops that. Each engine has a number, and the copy takes a
higher one when it takes over. From then on the copies refuse log records with the
old number. The old engine confirms nothing without a copy, so it stops. We did not
build this part. See
[replication](../concepts/replication.md).

## Deep dive: the same log, other trades

The copy replays the morning's log and ends with a trade the engine never
made. The code on both is the same.

- **What breaks:** an order that expires at a set time. If the engine reads
  the machine's clock to expire it, the engine and the copy read different
  times, and an order expires on one before a take and on the other after it.
- **Fix:** the engine writes the time on each order as it enters the log, and
  expires orders by that time. Then the log holds every input to a trade.
- **Cost:** a few bytes on each record. A quiet stock also needs a timer record in
  the log, or its orders expire only when the next order arrives.

We took SPY's 60 seconds from 10:00, 11,388 events. Each of the 4,319 orders
Nasdaq deleted in that minute instead expired on its own at the same moment.
We compared each run with a first run on the time written on each order.

| Clock                             | Run | Expired | Events that traded differently |
| --------------------------------- | --- | ------- | ------------------------------ |
| Time written on the order         | 1   | 4,319   | 0                              |
| Time written on the order         | 2   | 4,319   | 0                              |
| Machine clock, at the day's pace  | 1   | 4,318   | 111                            |
| Machine clock, at the day's pace  | 2   | 4,318   | 49                             |
| Machine clock, as fast as it goes | 1   | 0       | 1,626                          |

![Only the time written on each order gives the same trades every run](../../../../experiments/order-matching/charts/clock.svg)

The machine's clock changed 111 trades in one run and 49 in the next. A copy
that replays faster than the day, as every copy catching up does, saw no
order expire at all. The same holds for a random number or the order in which
two sockets are read: whatever decides a trade goes in the log.

## Deep dive: prices for 50,000 screens

The matching thread must never wait for a screen.

- **What breaks:** if the thread sends each change to each screen, one trade
  is 50,000 sends, and it matches nothing meanwhile.
- **Fix:** feed servers read the log, keep their own copy of the top of the
  book, and send the changes. A slow screen skips to the newest price.
- **Cost:** a screen misses some prices in a busy second. A firm that trades
  on every change reads the full feed from a server near the engine.

We counted each change of the best buy or sell price, or of the shares at it,
for every stock.

| Stock | Changes in the day | Half of the busy seconds under | 99 of 100 under | Busiest second |
| ----- | ------------------ | ------------------------------ | --------------- | -------------- |
| SPY   | 1,221,190          | 18                             | 234             | 1,213          |
| QQQ   | 1,117,884          | 13                             | 196             | 1,005          |
| AAPL  | 504,690            | 12                             | 95              | 728            |
| MU    | 649,113            | 14                             | 206             | 862            |

Most seconds carry a handful of changes. The busiest carry a thousand, which
nobody reads. A screen that redraws ten times a second needs the newest price
ten times a second.

## Other designs that work

- **A sequencer in front of many engines.** One process stamps every order
  with a number and multicasts it. Engines, copies and feeds all read the same
  numbered stream. It is our log, sent over the network instead of read from
  a disk.
- **Copies in another data centre.** The copy that confirms sits near the
  engine. A third copy far away follows without holding up confirmations, and
  loses the last milliseconds if both near machines die.
- **Snapshots of the book.** A new copy rebuilds the book by replaying the
  log from the morning, which grows all day. A snapshot every few minutes lets
  it start from there and replay only what came after.

## Say it in a minute

"Each stock has one book in memory, owned by one thread that takes orders one
by one, best price first and the oldest at a price. On a real Nasdaq day that
ran 16 to 20 million events a second, so one stock never needs a second
thread, and more threads on one book are slower or wrong. More cores take more
stocks. Before I confirm an order, I write it to a log, flushing the orders
that arrived together, and a second computer holds it too. That copy matches
the same log and takes over after 100 ms of silence, with a fence so the old
engine cannot write. Every input, including the time an order expires, is in
the log, so the copy makes the same trades. Feed servers read the log and send
prices, and a slow screen gets the newest."

Now say it yourself in [the practice question](https://lab.rising.sh/problems/order-matching/).

## Built and measured

We built the engine, its log and its copy, and replayed Nasdaq's TotalView-ITCH
sample for 30 July 2019 through them. We ran every test twice. The figures here
are from the first sitting, and the second agreed within 10 percent, except for the clock test. The
code, the results and the guesses the numbers proved wrong are in the
[order matching experiment](../../../../experiments/order-matching/).
