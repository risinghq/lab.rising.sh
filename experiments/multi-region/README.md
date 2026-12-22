---
title: A shop in several regions
summary: A shop's database in Virginia with copies in Iowa and Tokyo, links that add the real round trips between them, a lost region and a split network, to see what each choice costs and loses.
source: https://lab.rising.sh/practice/multi-region/
started: 2026-12-16
question: multi-region
status: done
lesson: "A copy that does not hold up commits loses the orders on the way when its region dies, and only a lease with commits that wait for a nearby copy stops a split from selling a unit twice."
---

## Brief

Our drill on several regions made claims about where the time goes for a
shopper far away, what a commit pays to wait for a copy, how many orders a lost
region takes with it, and what stops two regions selling the same last unit
while the network is split. Nobody had tried them. This experiment checks each
one on Postgres, with the measured round trips between real cloud regions.

## Design

- The shop's database is in Virginia. Streaming copies of it run in Iowa and in
  Tokyo, and a witness that hands out leases runs in Amsterdam.
- Each place reaches another over a link that holds every packet for half the
  median round trip between the Azure regions, in each direction. A cut stops
  everything on that link at once, and a heal delivers what waited.
- Orders record the region that took them and the time of their commit.
- A region that uses the lease sells only while it holds one, and counts it
  from the moment it asked, so it gives up no later than the witness frees it.

## Build

`src/` holds the shop:

- `schema.sql`: products, sellers, reviews, stock and orders.
- `shop.ts`: the product page as six queries and as one statement, an order,
  and a sale that takes one unit of stock.
- `lease.ts`: the witness and a region's view of its lease.

`bench/` starts the places and runs the tests:

- `lab.ts`: starts Virginia, the two copies, the links and the witness, and
  fills the shop.
- `runs/`: one file for each test below.
- `chart.ts`: draws the charts from `results.json`.

`bun run measure` needs Postgres 18 and a machine with at least three free
cores. `POSTGRES_BIN` names the folder of the Postgres programs when they are
not on the path. It keeps its databases in `/var/tmp/multi-region-bench`, and
`BENCH_DIR` moves that folder. It writes `results.json` and the charts.

```sh
cd experiments/multi-region
bun run measure
```

The [lesson](../../skills/system-design/references/lessons/multi-region.md)
goes through the design step by step, with diagrams.

## Data

- **Round trips**: the medians over the 30 days to 30 July 2026 from
  Microsoft's Azure network round-trip latency statistics (CC BY 4.0). Iowa to
  Virginia 29 ms, Tokyo to Virginia 162 ms, Virginia to Amsterdam 83 ms, Iowa to
  Amsterdam 110 ms.
- **The shop**: 10,000 products from 500 sellers, each with 20 reviews.
- **Orders**: 1,000 a second from 32 connections when a region is lost. 50
  sales a second on each side, over 100 items of 20 units, when the network
  splits.

## Measurements

We ran everything twice on one machine with an AMD EPYC 7B13, 24 cores and
47 GB of memory, with Postgres 18. The app, the databases and the load each had
their own eight cores. The figures below are from the first sitting. The second
agreed within a few percent, except where we say so.

| Claim in our first text | Measured |
| --- | --- |
| A page of six queries from Tokyo costs six round trips. | **Yes.** 983 ms, against 972 ms for six trips. |
| One statement, or a copy in Tokyo, makes the page fast. | **Yes.** 166 ms for one statement, 1.3 ms on the copy. |
| Only the queries cost round trips. | **No.** A new connection for each page added 8 more: 2,290 ms in all. |
| A shopper reading the copy right after an order may not see it. | **Yes.** 200 of 200 reads missed it. Waiting for Tokyo to apply it missed none. |
| A commit that waits for a copy pays the round trip to it, and no more. | **Yes.** 33.5 ms for Iowa, 170 ms for Tokyo, 2.3 ms for none. |
| An order that waits for Iowa is never lost with Virginia. | **Yes.** 0 lost, against 17 with no wait and 85 for Tokyo. |
| 32 connections carry 1,000 waiting orders a second. | **No.** They carried about 890, and the orders queued. |
| A lease stops two regions selling the same unit. | **Partly.** It sold 38 units twice, against 63 with none. Only the lease with commits that wait for Iowa sold none twice. |

### A page from Tokyo

Tokyo is 162 ms from Virginia. Each way built the same product page 200 times.

| Way to build the page | Median | 99 of 100 under | Round trips |
| --- | --- | --- | --- |
| six reads, one after another, over open connections | 983 ms | 1,970 ms | 6.1 |
| six reads on a new connection for each page | 2,290 ms | 2,290 ms | 14.1 |
| one statement for the whole page | 166 ms | 333 ms | 1 |
| six reads on the copy in Tokyo | 1.3 ms | 7.7 ms | 0 |

![Each trip across the ocean costs the whole round trip](charts/distance.svg)

A new connection cost eight round trips before the first query, for the TCP
handshake and the login.

### Reading your own order

A shopper placed an order in Virginia and read it back from the copy in Tokyo
at once, 200 times.

| Virginia answers | Reads that missed the order | Order and read, median | 99 of 100 under |
| --- | --- | --- | --- |
| before Tokyo has the order | 200 | 166 ms | 680 ms |
| once Tokyo shows the order | 0 | 333 ms | 826 ms |

In the second sitting 192 of 200 reads missed it.

### What a commit waits for

Each setting placed orders for 10 seconds, on one connection and on 32.

| Virginia waits for | One connection, median | A second | 32 connections, median | A second |
| --- | --- | --- | --- | --- |
| no copy | 2.28 ms | 466 | 4.56 ms | 7,158 |
| Iowa | 33.5 ms | 30 | 35.7 ms | 893 |
| Tokyo | 170 ms | 6 | 170 ms | 192 |
| the nearer of the two | 33.5 ms | 30 | 35.7 ms | 895 |
| both copies | 170 ms | 6 | 170 ms | 192 |

![A commit that waits for a copy waits for the distance](charts/commit.svg)

### Virginia is gone

Orders arrived at 1,000 a second for 10 seconds on 32 connections. Then the
link from Virginia to the copy was cut and the copy promoted.

| Copy | Virginia waits | Confirmed | Lost | Commit, median | 99 of 100 under |
| --- | --- | --- | --- | --- | --- |
| Iowa | no | 9,998 | 17 | 3.4 ms | 5.3 ms |
| Iowa | yes | 8,918 | 0 | 584 ms | 1,070 ms |
| Tokyo | no | 9,999 | 85 | 3.5 ms | 8.6 ms |

![A copy that lags loses the orders still on the way](charts/lost-region.svg)

Promoting the copy took 106 ms. When Virginia waited for Iowa, 32 connections
could place about 890 orders a second, as the commit test shows. The other
orders queued, so the median commit took 584 ms and 1,082 orders were not yet
confirmed at the cut. The second sitting lost 17 and 84, and confirmed 8,856
with the wait.

### The network splits

For 30 seconds the network parted Virginia from Iowa, Tokyo and the witness.
Shoppers on each side tried 50 sales a second of the last units of 100 items,
20 units each.

| How Iowa takes over | Confirmed | Sold twice | Lost | Iowa took over | Virginia sold during the split |
| --- | --- | --- | --- | --- | --- |
| when Virginia stops answering | 1,810 | 63 | 173 | 6.1 s | 173 |
| after Virginia's lease ran out | 1,736 | 38 | 124 | 6.3 s | 124 |
| the lease, and each sale waits for Iowa | 1,621 | 0 | 0 | 6.3 s | 0 |

![Only a lease and a waiting commit stop the double sale](charts/split.svg)

Every sale Virginia confirmed during the split was lost, because Iowa never
received it. With the lease, Virginia stopped before Iowa started, and Iowa
still sold again the units of Virginia's last sales. The second sitting sold
106 and 56 units twice, and lost 280 and 191.

### What these numbers do not show

- The links add a fixed delay. Real links vary, and drop packets.
- In the first case Virginia's shoppers stopped buying 3.6 s into the split,
  not after 30 s. We think Iowa's sales that the cut left half done kept their
  row locks in Virginia, and Virginia's own sales queued behind them until all
  eight of its connections waited. A Virginia with more connections would have
  sold longer, and sold more units twice.
- One witness is one place. A real one is three or five, in different regions,
  so that losing one does not stop every sale.
- Everything ran on one machine, so the round trips are the only distance.
