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
  and cancels in a day, and 100,000 orders a second when the market opens in the morning.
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

- We plan for a short peak of 100,000 orders a second on one stock. That leaves 10 µs for each order. A wait for the disk takes
  longer than that, so an order cannot have one of its own.
- On a real day in 2019, the busiest stock on Nasdaq had 2.2 million orders, trades and cancels.
  All of them took 53 MB of memory in our build. The other stocks are smaller, so one machine
  can hold many books.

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

- `POST /orders` takes the stock, the side, the price, the shares and, if the trader wants
  one, the time when the order ends. It returns `201` with the order id and its sequence number
  once the order is safe.
- `DELETE /orders/{id}` returns `200` with the shares it took off the book. A
  cancel can lose the race with a trade, so 0 is a normal answer.
- Trades and prices go out over a connection that stays open. Each has its
  sequence number, so a client sees a gap and asks for what it missed.

The trader comes from the session, never from the body.

## Design: a book in memory

Here is a small sell side of one book:

| Price  | Waiting, oldest first          |
| ------ | ------------------------------ |
| 10.01  | Ana 100 shares, Ben 200 shares |
| 10.02  | Cy 500 shares                  |

Dana wants to buy 150 shares at 10.02 or better. She gets Ana's 100 at 10.01, because that is the
best price and Ana came first. Then she gets 50 of Ben's. Ben still waits with 150.

The code is a short loop that does the same:

```ts
while (shares > 0 && bestPriceAllows(price)) {
  const waiting = oldestAtBestPrice();
  const traded = Math.min(shares, sharesOf(waiting));
  trade(waiting, traded);
  shares -= traded;
}
if (shares > 0) keepInBook(order, shares);
```

## Design: one thread for each book

```mermaid
flowchart LR
  T[Trader] --> G[Gateway]
  G --> E[Engine: one thread per book]
  E -->|confirmations, trades| G
  classDef new fill:#dbeafe,stroke:#2563eb
  class E new
```

The gateway checks each order and hands it to the engine. In the engine, one thread owns the book
of a stock. A thread is one line of work that a processor core runs. It keeps the book in memory
and takes the orders one by one. Nothing else touches the book, so nothing has to be locked.

**Is one thread fast enough?** We replayed the eight busiest stocks of that day in 2019. Each one
ran at 16 to 20 million orders, trades and cancels a second on one thread. 999 of 1,000 took
about 1 µs or less, and the budget is 10.

## Design: why not more threads on one book?

It is the tempting fix for a busy stock. We ran one stock's day on one shared book in two ways. In the
first, the threads took turns with a lock. In the second they raced: each matched at once, without
waiting. We then counted the trades that went to the wrong order.

| Threads | Taking turns, a second | Racing, a second | Racing, wrong trades |
| ------- | ---------------------- | ---------------- | -------------------- |
| 1       | 16.7 million           | 15.9 million     | 0                    |
| 8       | 1.9 million            | 1.8 million      | 122,184              |

**What breaks:** racing trades with the wrong orders. Taking turns is right, but eight threads are
nine times slower than one, because they spend their time passing the lock.

**What works:** give each thread whole stocks of its own. Nothing is shared, so the lock can go
too: one thread then reached 18 million a second, and eight reached 79 million in all. So use more cores for more stocks, never for one
stock.

See [hot counters](../concepts/hot-counters.md) for the same choice on a
single counter.

## Design: why not a database?

**What is missing:** the book is only in memory. When the machine loses power, every waiting order is
gone, and we confirmed them.

A database would keep them safe, and it is the first thing many people reach for. We stored each
order in Postgres as one transaction:

| Connections | Orders a second |
| ----------- | --------------- |
| 1           | 708             |
| 32          | 10,952          |

**What breaks:** one connection keeps the orders in their line, and it is far too slow. Many
connections are faster, but then nobody knows who came first. And 10,952 is still a tenth of what
we need.

## Design: a log before the confirmation

```mermaid
flowchart LR
  T[Trader] --> G[Gateway]
  G --> E[Engine]
  E -->|1. append| L[(Log on disk)]
  L -->|2. safe on disk| E
  E -->|3. confirm| G
  classDef new fill:#dbeafe,stroke:#2563eb
  class L new
```

We need only one thing from a database: a record on disk of every order, in their order. That is a
file that only grows at its end, a log.

**Fix:** the engine adds each order to the log, and confirms the order once it is safe there. The book
itself needs no disk, because replaying the log builds it again.

## Design: one flush for many orders

**What breaks:** writing to a file is not yet safe. The data first stays in memory, and a power cut
loses it. To make it safe, the program asks the disk to finish, which is called a flush, and waits.
With one flush for each order, we reached 403 orders a second. That is even slower than one
connection to Postgres.

**Fix:** one flush for all the orders that arrived while the last flush ran. The same disk then took
over a million orders a second.

**Cost:** an order waits for the flush before its own. At 100,000 orders a second, 99 of 100 were
confirmed in under 7 ms, and we promised 20.

> **A good place to stop the first time.** The engine now matches fast, and a restart loses nothing.
> Try the first questions of the [drill](../quizzes/order-matching.md). One promise is still open:
> no confirmed order is lost if the whole computer dies. The next section keeps it.

## Design: a second computer follows the log

**What is missing:** a log on one disk dies with that disk.

```mermaid
flowchart LR
  G[Gateway] --> E[Engine]
  E -->|log records| C[Copy engine]
  C -->|holds them| E
  E -->|confirm| G
  classDef new fill:#dbeafe,stroke:#2563eb
  class C new
```

**Fix:** a second computer receives the log as it is written, and matches the same orders on its own
book. The engine confirms an order only once the copy holds it too. When the copy hears nothing
from the engine for 100 ms, it takes over.

**Cost:** 99 of 100 orders were then confirmed in 13.5 ms, still under 20. In our test both ran on
one machine, so add the network between them.

We killed the engine three times at 100,000 orders a second. The copy took over after about
101 ms each time. No confirmed order was lost, and the copy had made the same trades.

About 900 orders had reached the copy and were never confirmed. Their traders do not know
whether they traded, so the copy tells them when it takes over.

## Deep dive: two engines at once

The network stops for 200 ms. The engine still runs, but the copy hears nothing and takes over.

- **What breaks:** two engines now confirm orders for the same stock.
- **Fix:** each engine has a number, and the copy takes a higher one when it takes over. From then on,
  the other copy refuses log records with the old number. The old engine confirms nothing without a
  copy, so it stops. This number is called a fence.
- **Cost:** one more field in every log record.

## Deep dive: why two copies

- **What breaks:** with one copy, a takeover leaves nobody to follow the new engine. It must stop
  confirming, or go on with its orders in one place.
- **Fix:** run two copies. The engine confirms when the first of them holds the order. After a
  takeover, the other one follows the new engine, and you start a third.
- **Cost:** one more computer for each engine. In return, one slow or dead copy holds up nobody.

We built one copy, so the fence and the second copy are not tested. See
[replication](../concepts/replication.md).

## Deep dive: which copy takes over?

The engine confirms when the first of two copies holds the order. So one copy may be a few orders
behind the other.

- **What breaks:** the engine dies, and the copy that is behind takes over. It never saw the last
  orders, and they were confirmed.
- **Fix:** the two copies compare how far their logs go, and the one with more takes over. It starts
  only after the other has accepted its new number, so the old engine can confirm nothing in
  between.
- **Cost:** a takeover needs both copies. If one is already down, a person decides.

## Deep dive: the same log, other trades

The copy replays the morning's log and ends with a trade the engine never
made. The code on both is the same.

- **What breaks:** an order that expires at a set time. If the engine reads
  the machine's clock to expire it, the engine and the copy read different
  times. An order then expires before a trade on one, and after it on the other.
- **Fix:** the engine writes the time on each order as it enters the log, and
  expires orders by that time. Then the log holds every input to a trade.
- **Cost:** a few bytes on each record. A quiet stock also needs a timer record in
  the log, or its orders expire only when the next order arrives.

We replayed one busy minute in which 4,319 orders expired. With the time written on each order,
every run made the same trades. With the machine's clock, one run changed 111 trades and the
next changed 49.

The rule is wider than time. Whatever decides a trade goes in the log, such as a random number
or which of two messages was read first.

## Deep dive: prices for 50,000 screens

The matching thread must never wait for a screen.

- **What breaks:** if the thread sends each change to each screen, one trade
  is 50,000 sends, and it matches nothing meanwhile.
- **Fix:** feed servers read the log, keep their own copy of the best
  prices, and send the changes. A slow screen skips to the newest price.
- **Cost:** a screen misses some prices in a busy second. A firm that trades
  on every change gets all of them, unskipped, from a server near the engine.

The best price of the busiest stock changed 1,213 times in its busiest second. Nobody can read
that. A screen that redraws ten times a second needs only the newest price, ten times a second.

## Other designs that work

- **One process that numbers the orders.** It is called a sequencer. It stamps every order
  with a number and sends it to everyone at once. Engines, copies and feeds all read the same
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
that arrived together, and the first of two copies holds it too. A copy matches
the same log and takes over after 100 ms of silence, the one with more of the log
first, with a fence so the old engine cannot write. Every input, including the time an order expires, is in
the log, so the copy makes the same trades. Feed servers read the log and send
prices, and a slow screen gets the newest."

Now close the page and say it yourself.

## Built and measured

We built the engine, its log and its copy, and replayed Nasdaq's TotalView-ITCH
sample for 30 July 2019 through them. We ran every test twice, some time apart.
The figures here are from the first time, and the second agreed within 10 percent, except for the clock test. The
code, the results and the guesses the numbers proved wrong are in the
[order matching experiment](../../../../experiments/order-matching/).
