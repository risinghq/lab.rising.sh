---
topic:
  title: Stock exchange
  summary: Match buyers and sellers in a strict order, 100,000 times a second, and come back after a crash without a lost trade.
  group: money
  order: 3
concepts: [replication, hot-counters]
questions:
  - id: who-first
    ask: >-
      Three people want to buy. Ana offers 10.02 at 9:01. Ben offers 10.05 at 9:03. Carla
      offers 10.05 at 9:02. Someone sells at the best price. Who buys?
    options:
      - text: Ana, because she came first.
        why: The price comes first. The seller gets more from the others.
      - text: Ben, because his offer is the newest.
        why: Ben and Carla offer the same, and then the older offer wins.
      - text: Carla, who has the best price and was there before Ben.
        right: true
        why: The best price wins, and among equals the first. So an order's place in the line is worth money.
  - id: one-thread
    ask: >-
      All orders for one stock change the same list. You need 100,000 a second. What is the
      fastest safe way?
    options:
      - text: Many threads, with a lock around the list.
        why: The threads wait for the lock one after the other, and passing it around costs time too.
      - text: One thread that keeps the list in memory and takes the orders one by one.
        right: true
        why: >-
          An order needs less than 10 microseconds if nothing waits. With one thread there is
          nothing to lock, and the order of events is clear.
      - text: A database transaction for each order.
        why: Each commit waits for the disk and for the row of that price. It reaches a few thousand.
  - id: crash
    ask: The list lives only in memory. The computer loses power. How do you not lose a trade?
    options:
      - text: Save a copy of the list every minute.
        why: The trades of the last minute are gone, and people have been told about them.
      - text: >-
          Write each order to a log on two computers before it is matched. After a crash, play the
          log again.
        right: true
        why: >-
          The same orders in the same sequence give the same trades. A second computer that
          follows the log takes over within a second.
      - text: Ask the traders to send their orders again.
        why: They would come in another sequence, and other people would get the trades.
  - id: same-result
    ask: >-
      The second computer plays the same log and ends with a different trade. What could be in
      the code?
    options:
      - text: It reads its own clock to decide whether an order has expired.
        right: true
        why: >-
          Two computers have two clocks. Write the time into the log with the order, and both
          decide the same.
      - text: It uses another kind of processor and is slower.
        why: A slower computer gets the same result later.
      - text: The log is too long.
        why: The length costs time. The result depends only on what is in it.
  - id: prices-out
    ask: 50,000 screens show the live price. The matching thread must not wait for them. How do they get it?
    options:
      - text: The thread sends each change to each screen.
        why: It then does 50,000 sends for one trade, and matches nothing meanwhile.
      - text: The screens ask the thread for the price every second.
        why: 50,000 questions a second take time from the one thread that has none to spare.
      - text: >-
          Other computers follow the log and send the prices. A slow screen gets the newest price
          and misses some between.
        right: true
        why: The thread writes the log anyway. A person cannot read 1,000 prices a second, so the newest is enough.
---
