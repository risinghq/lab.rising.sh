---
title: More on several regions
summary: How many connections waiting orders need, how fast one popular item can sell, and what happens when the witness is lost.
---

# More on several regions

In the [lesson](../lessons/multi-region.md), every order waits until Iowa or Tokyo has it.
These parts look at what that wait does to the rest of the shop. Read them when the lesson
is clear, or when an interviewer has time left.

## Deep dive: waiting orders fill the connections

A thousand orders arrive every second, and the shop has 32 open connections to its database.

- **What breaks:** an order keeps its connection while it waits for Iowa, about 36 ms when many orders wait at once. One
  connection then places about 28 orders a second, and 32 of them place about 890. The other
  orders stand in line, and the line grows. In our build the median order took 584 ms and
  not 36. When Virginia went dark, 1,082 of 10,000 orders were not yet confirmed.
- **Fix:** multiply the orders a second by the time each one takes. 1,000 × 0.036 s is 36
  connections busy at once. Open about twice that, so a busy second fits too.
- **Cost:** some memory in the database for each connection.

None of the confirmed orders was lost. The shoppers who stood in line had no answer yet, so
their page has to say that the order is still open.

## Deep dive: one item sells out in a minute

A pair of shoes goes on sale, and everybody wants the same one.

- **What breaks:** an order locks the row with the stock of its item, so that two orders
  cannot take one unit. The lock stays until the order is committed, and the commit waits
  for Iowa. So one item sells about 30 times a second, however many servers there are.
- **Fix:** split the stock of that item over several rows. 1,000 units become ten rows of
  100, and each order takes from one of them. Ten rows allow about 300 sales a second.
- **Cost:** near the end, some rows are empty and others are not. An order that finds an
  empty row has to try the next one. See [hot counters](../concepts/hot-counters.md).

We measured the 30 a second. We did not build the split rows.

## Deep dive: the witness is lost too

The witness in Amsterdam restarts.

- **What breaks:** nobody can renew the lease. After six seconds Virginia has to stop, although
  nothing is wrong with it.
- **Fix:** run three witnesses in three places. A region holds the lease when two of the three
  agree. One can then be lost, and two regions can never both have two of three. Do not write this
  yourself: etcd, ZooKeeper and Consul are made for it.
- **Cost:** three small servers, and a round trip to the second nearest for each renewal.

Our build had one witness.
