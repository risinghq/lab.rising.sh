---
title: Order matching
level: advanced
summary: Match buyers and sellers of a stock in a strict order, confirm each order in milliseconds, and lose none when the computer dies.
brief: >-
  A stock exchange takes orders to buy and sell shares at a price, and matches
  them. An order that finds no match waits on the stock's book until a match
  comes or its owner cancels it. Traders see every trade they make, and
  screens everywhere show the best prices. Design the engine that matches the
  orders and the way it survives a crash.
scale:
  - figure: 9K
    label: stocks
  - figure: 2M
    label: orders, trades and cancels a day on the busiest stock
  - figure: 100K
    label: orders a second on the busiest stock at the open
  - figure: 1K
    label: changes of its best price in its busiest second
  - figure: "0"
    label: confirmed orders that may be lost
functional:
  - Place an order to buy or sell a number of shares of one stock at a price or better.
  - Cancel an order that has not traded yet, or give it a time when it ends.
  - Tell each trader about each trade their orders make.
  - Send the best buy and sell prices of each stock to anyone who follows them.
nonFunctional:
  - The best price trades first, and at one price the oldest order.
  - An order is confirmed within 20 ms.
  - No confirmed order is lost if a computer dies, and trading goes on within a second.
  - The same orders give the same trades every time.
outOfScope:
  - Accounts, money and who owns which shares after a trade.
  - Opening and closing auctions.
  - Order types beyond a price limit, such as stops.
concepts:
  - hot-counters
  - replication
  - capacity-arithmetic
  - resource-apis
lesson: order-matching
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the exchange must do, in three to five short sentences. Cover
      what a trader sends, what can happen to the order, what they can do while
      it waits, and what they hear about each trade.
    points:
      - id: place
        required: true
        text: An order with a side, a price and shares.
        ask: A trader wants 100 shares of a stock, but not above 10.05. What do they send, and what can happen to it?
        answer: An order says buy or sell, the stock, the shares and the limit price. It trades at once with what it can, and the rest waits on the book.
      - id: cancel
        required: true
        text: A waiting order can be canceled.
        ask: The trader changes their mind about the shares still waiting. What can they do?
        answer: Cancel the order. Shares that already traded stay traded; the rest leave the book.
      - id: fills
        required: true
        text: Each trade reaches both traders.
        ask: The order traded 60 shares at 10.04 and 40 at 10.05. What does the trader hear?
        answer: One message for each trade, with the shares and the price, to the buyer and to the seller.
      - id: prices-out
        required: false
        text: The best prices go out to everyone.
        answer: Anyone can follow a stock and get its best buy and sell prices, and the shares at each, as they change.
  - kind: non-functional
    minutes: 3
    prompt: >-
      Say how well the engine must work, with a number where you can. Cover who
      trades first when two orders offer the same price, the load on the busiest
      stock and the time for one order, and what a confirmation promises after a
      crash.
    points:
      - id: price-time
        required: true
        text: A strict rule for who trades.
        ask: Two buyers offer the same price, and one came a second earlier. A seller comes. Who buys, and why must it never vary?
        answer: The best price first, and at one price the oldest order. A place in the line is worth money, so the rule is exact on every order.
      - id: rate
        required: true
        text: The load in numbers.
        ask: How many orders a second must the busiest stock take, and how long may each take?
        answer: 100,000 a second at the open is 10 µs an order on one thread. That is the whole budget, with nothing to spare for a wait.
        concept: capacity-arithmetic
      - id: never-lose
        required: true
        text: A confirmed order survives a crash.
        ask: The engine confirmed an order, then lost power. What must still be true?
        answer: The order is still there, and the trades it made are the same, after the engine comes back or another takes over.
      - id: same-result
        required: false
        text: The same orders give the same trades.
        answer: Played again from the same orders, the engine makes the same trades. That is how a copy and an audit can trust it.
  - kind: entities
    minutes: 2
    prompt: >-
      Name each thing the engine must remember, and what it holds. Cover one
      order, the orders that wait on a stock and how they are sorted, and what
      is left when two orders meet.
    points:
      - id: order
        required: true
        text: An order and its place in the line.
        ask: What does one order hold?
        answer: "Order: id, trader, stock, buy or sell, price, shares left, and the sequence number that gives its place."
      - id: book
        required: true
        text: The book of each stock.
        ask: Where do the waiting orders live, and in what order?
        answer: "Book: for one stock, the buy orders from the highest price down and the sell orders from the lowest up, each price a line oldest first."
      - id: trade
        required: true
        text: A trade.
        ask: What do you store when two orders meet?
        answer: "Trade: stock, buying order, selling order, shares, price, sequence number."
      - id: book-fits
        required: false
        text: The size of a book.
        answer: The busiest stock's book for a whole day held 53 MB in our build. Every book fits in one machine's memory.
        concept: capacity-arithmetic
  - kind: api
    minutes: 3
    prompt: >-
      Give the calls to place an order and to cancel one, with what goes in and
      what comes back. Say what a cancel answers when the order has just traded.
    points:
      - id: place-call
        required: true
        text: A call that places an order.
        ask: How does a trader send the order, and what comes back?
        answer: POST /orders with the stock, side, price and shares returns 201 with the order id and its sequence number once the order is in the log. Trades follow as messages.
        concept: resource-apis
      - id: cancel-call
        required: true
        text: A cancel that can lose the race.
        ask: The trader cancels an order that traded a microsecond ago. What does the API answer?
        answer: DELETE /orders/{id} returns 200 with the shares it took off, which can be 0. The engine decides by the order of the log.
        concept: resource-apis
      - id: stream
        required: false
        text: A stream, not a poll.
        answer: Trades and prices go out over a long-lived connection, each with its sequence number, so a client sees a gap and asks for what it missed.
  - kind: design
    title: One book at the open
    minutes: 5
    scenario: >-
      At 9:30 the busiest stock gets 100,000 orders a second. Every order may
      change the same best price, and every one must see the orders before it.
    prompt: >-
      Say how many threads may change one stock's book, and why. Say what more
      threads on that book would do. The exchange has 9,000 stocks and a server
      with 24 cores. Say how you use them.
    points:
      - id: one-thread
        required: true
        text: One thread owns each book.
        ask: How many threads may change one book, and why?
        answer: One. It keeps the book in memory and takes the orders one by one, so nothing locks and the order of events is plain. Our build matched a whole day at 16 to 20 million events a second, 999 of 1,000 under about 1 µs.
        concept: hot-counters
      - id: not-more-threads
        required: true
        text: More threads on one book do not help.
        ask: Why not four threads with a lock, or four with no lock?
        answer: With a lock they take turns and pay to pass it; in our build four were more than five times slower than one. With no lock they trade the wrong orders.
      - id: split-by-stock
        required: true
        text: Stocks are split across threads.
        ask: You have 9,000 stocks and 24 cores. How do you use them?
        answer: Each thread owns some stocks, and a stock never moves while it trades. Eight threads with books of their own matched more than 70 million events a second.
      - id: not-a-database
        required: false
        text: A database per order is too slow.
        answer: A transaction per order commits to disk and waits for the row of its price. We got 708 a second on one connection and 10,952 on 32.
  - kind: design
    title: The engine dies
    minutes: 5
    scenario: >-
      The computer that runs the engine loses power mid-morning. Traders hold
      confirmations for orders it took a moment ago.
    prompt: >-
      Say what must have happened before a trader is told that the order is
      taken. Then say how trading goes on within a second, and what saves an
      order when the first computer's disk is gone too.
    points:
      - id: log-first
        required: true
        text: A log before the confirmation.
        ask: When may the engine tell a trader their order is taken?
        answer: Once the order is in a log on disk, and only then. The orders that arrived together are flushed together, so the disk is not the limit. One flush per order managed 403 a second; flushed together, over a million.
      - id: second-computer
        required: true
        text: A second computer follows the log.
        ask: How does trading go on within a second?
        answer: A second computer reads the log as it is written and matches the same orders into its own book. When it hears nothing for a short time, it takes over. Ours took over 100 ms after a kill and lost no confirmed order.
        concept: replication
      - id: copy-before-confirm
        required: true
        text: The copy holds the order before the confirmation.
        ask: An order was on the first computer's disk, and that disk is gone. What rule saves it?
        answer: The engine confirms only once the copy holds the order too. That about halved the rate in our build, to 568,673 a second, and still confirmed 99 of 100 in 13.5 ms.
        concept: replication
      - id: false-takeover
        required: false
        text: Two engines at once.
        answer: If the network stalls for longer than the silence, the copy takes over while the first still runs. A fence, such as a number the log only lets one writer use, stops the old one from writing.
  - kind: design
    title: The same log, other trades
    minutes: 4
    scenario: >-
      The copy replays the morning's log and ends with a trade the first engine
      never made. The code on both is the same.
    prompt: >-
      Find what the code can read that differs between the two computers. Some
      orders end at a set time, so think of those. Then say how you make both
      decide the same.
    points:
      - id: clock
        required: true
        text: The machine's clock is an input.
        ask: Some orders expire at a set time. What does the code read to expire them?
        answer: If it reads the machine's clock, two runs see different times. In our build, two runs at the day's pace traded 111 and 49 events differently.
      - id: time-in-log
        required: true
        text: Time is written into the log.
        ask: How do both computers decide the same?
        answer: The engine writes the time on each order as it enters the log, and expires by that time. Run on that time, two runs traded the same in every event.
      - id: no-other-inputs
        required: false
        text: Nothing else from outside.
        answer: The same holds for a random number or the order of two sockets. Whatever decides a trade is in the log.
  - kind: deep-dive
    title: Prices for 50,000 screens
    minutes: 4
    prompt: >-
      50,000 screens show the busiest stock's best prices live. The matching
      thread must never wait for them. How do the prices get out?
    points:
      - id: feed-follows-log
        required: true
        text: Other computers follow the log.
        ask: Who sends the prices?
        answer: Feed servers read the log, keep their own copy of the top of the book, and send the changes. The matching thread sends nothing to screens.
        concept: replication
      - id: newest-wins
        required: true
        text: A slow screen gets the newest price.
        ask: The best price changed 1,213 times in one second. What does a slow screen get?
        answer: Only the newest price. A person cannot read 1,000 prices a second, so a slow client skips to the latest.
      - id: traders-get-all
        required: false
        text: Traders who need every change pay for it.
        answer: A firm that trades on every change reads the full feed from a server near the engine, not the screen feed.
---

A **gateway** checks each order and gives it to the **engine** of its stock.
The engine writes the order to a **log**, matches it on its **book** in memory
and confirms it once a copy has it too. Two **copies** follow the log and can take
over. **Feed servers** follow it as well and send the prices.

```mermaid
flowchart LR
  Trader --> G[Gateway]
  G --> E[Engine, one thread per book]
  E --> L[(Log)]
  E -->|log records| C[Two copy engines]
  L --> F[Feed servers]
  F --> Screens
  E -->|confirmations, trades| G
```

## The book

Each stock has one book in memory: buy orders from the highest price down, sell
orders from the lowest up, each price a line oldest first. One thread owns it
and takes the orders one by one.

## The log

The engine writes each order with its time to the log, flushes the orders that
arrived together, and confirms them once the copy holds them too.

## The copy

The copy reads the log and matches the same orders on its own book. It takes
over when the engine falls silent. Of the two, the one with more of the log does it, with a
higher number, and only after the other has agreed to refuse records from the old engine. Because every input is in the log, it ends
with the same book and the same trades.

## Trade-offs

- One thread per book caps one stock at what one core can do. In our build that
  was more than 16 million events a second, far above any stock's load.
- Waiting for the copy before each confirmation costs milliseconds. Without it,
  a lost disk loses orders that traders were told were taken.
- The silence before a takeover trades speed for safety. A short one takes over
  sooner and more often by mistake.
