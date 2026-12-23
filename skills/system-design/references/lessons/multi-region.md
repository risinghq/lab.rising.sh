---
title: A shop in several regions
summary: Serve a shop's pages from nearby, choose what each order waits for, lose a whole region, and keep two regions from selling the same last unit while the network is split.
---

# Worked example: a shop in several regions

## The problem

An online shop runs from one region, Virginia. A third of its shoppers are in
Japan, and its pages are slow there. The owner also wants to know what happens
on the day Virginia goes dark.

- Scale: 10,000 products, 1,000 orders a second at the busiest hour. A round
  trip from Tokyo to Virginia takes 162 ms, and from Iowa to Virginia 29 ms.
- Out of scope: payments, search, pictures, and moving accounts between
  regions.

Four questions change the design. Ask them, then state the answer you assume:

- **What is slow in Tokyo, the server or the distance?** The distance. The
  database needs a few milliseconds of each query.
- **What must every region agree on?** The stock. A product page may be a
  moment old. A unit may not be sold twice.
- **How many orders may a lost region take with it?** Agree on a number with
  the owner before the day comes. Zero costs a round trip on every order.
- **Is there a third place to ask?** When two regions lose each other, someone else must say
  which one goes on. A small server in Amsterdam can, as the last deep dive shows.

## Functional requirements

- Show a product page with its seller, reviews, rating and stock.
- Place an order and take one unit of stock.
- Keep selling when one region is gone.

## Non-functional requirements

- A product page in Tokyo loads about as fast as one in Virginia.
- A shopper sees their own order right after placing it.
- The owner knows how many confirmed orders a lost region may take with it.
- No unit is sold twice.

Arithmetic: a page of six queries, one after another, costs six round trips.
From Tokyo that is 6 × 162 = 972 ms before the database does any work. One
statement costs one trip, 162 ms. A copy in Tokyo costs no trip.

## Core entities

```mermaid
erDiagram
  PRODUCT ||--o{ REVIEW : has
  SELLER ||--o{ PRODUCT : sells
  PRODUCT ||--|| STOCK : "units left"
  PRODUCT ||--o{ ORDER : "sold in"
  ORDER {
    bigint id
    int item
    text region
    timestamptz at
  }
```

Virginia writes all of it. Iowa and Tokyo hold copies that follow Virginia's
log. An order records the region that took it and the time of its commit, so
after a split the two sides can be added up.

## API

- `GET /products/{id}`: the whole page, from the nearest copy.
- `POST /orders` with `{item}`: takes one unit. One region sells at a time, and that
  is Virginia at first.

## Design: a page in Tokyo

The page asks for the product, its seller, five reviews, the rating, the stock,
and four more products of the seller. Written one call at a time, each query
waits for the one before.

| Page from Tokyo                            | Median   |
| ------------------------------------------ | -------- |
| Six queries to Virginia, one after another | 983 ms   |
| The same on a new connection               | 2,290 ms |
| One statement to Virginia                  | 166 ms   |
| Six queries to the copy in Tokyo           | 1.3 ms   |

- **Fix one:** ask for the page in one statement. It costs one round trip.
- **Fix two:** read from the copy in Tokyo. It costs none.
- **Fix three:** keep a pool of open connections in every region. A new
  connection to Virginia pays several round trips before the first query, for
  the TCP handshake and the login. That is the gap between 983 ms and 2,290 ms.
- **Cost:** the copy may be a moment behind Virginia.

## Design: reading your own order

A shopper in Tokyo places an order in Virginia, then reloads the page from the
copy in Tokyo.

- **What breaks:** the copy has not received the order yet. The shopper sees a
  page without it. Measured, 200 of 200 reads right after the write missed it.
- **Fix:** for a few seconds after a write, read that shopper's pages from
  Virginia. Or have each order wait until Tokyo can show it. In Postgres that is a setting,
  `synchronous_commit = remote_apply`. Measured, that missed none and the
  order took 333 ms, two round trips.
- **Cost:** reading from Virginia costs a round trip for those few seconds.
  Waiting for Tokyo costs one on every order, for every shopper.

## Design: what a commit waits for

Virginia can answer an order once it is on its own disk, or wait until a copy
has it too. One connection placing orders one after another:

| Virginia waits for       | Median commit |
| ------------------------ | ------------- |
| No copy                  | 2.3 ms        |
| Iowa                     | 33.5 ms       |
| Tokyo                    | 170 ms        |
| Either of Iowa and Tokyo | 33.5 ms       |
| Both                     | 170 ms        |

A commit that waits pays the round trip to the copy it waits for. Wait for the
nearest copy that does not fail with Virginia: Iowa, in another region 29 ms
away. With two copies to choose from, the first to answer is always Iowa, so
"either" costs about the same as Iowa alone and survives Iowa's loss.

## Deep dive: Virginia is gone

Orders arrive at 1,000 a second. Then the link from Virginia to the copy is cut,
as if Virginia went dark, and the copy is promoted: it stops following and starts to take
orders itself. We count the orders that
Virginia confirmed to a shopper and that the copy does not have.

| Copy that takes over          | Confirmed orders lost |
| ----------------------------- | --------------------- |
| Iowa, Virginia does not wait  | 17                    |
| Iowa, Virginia waits for it   | 0                     |
| Tokyo, Virginia does not wait | 85                    |

- **What breaks:** a copy that does not hold up commits loses the orders still
  on the way to it. The further away, the more are on the way: 17 ms of orders
  for Iowa, 85 ms for Tokyo.
- **Fix:** make every order wait for Iowa or Tokyo, whichever answers first. A
  confirmed order is then in two regions, and sales go on if Iowa dies. At a
  takeover, promote the copy that is furthest ahead.
- **After it:** the front door sends orders to Iowa. When Virginia returns, it
  drops the rows Iowa never got, lists them for support, and joins as a copy.
- **Cost:** 29 ms on every order. The copy was promoted in 106 ms; deciding
  that Virginia is gone takes longer than that.

The wait also holds the lock on the stock row, so one item sells at most about 30
times a second. And it holds a connection. An order that waits holds its connection for
about 36 ms, so 32 connections place about 890 orders a second. At 1,000 a
second the orders queued: the median commit took 584 ms, and 1,082 of the
10,000 orders were not yet confirmed when Virginia went. None of the confirmed
orders was lost. At 1,000 orders a second and 36 ms each, about 36 connections
are busy at once, so give the pool twice that.

The orders that a copy loses are not gone from the world. The payment provider
has them. Write down before the bad day how they are found and entered again.

## Deep dive: the network splits

Virginia loses its links to every other place for 30 seconds. All
regions are healthy, and shoppers near each keep buying the last units of 100
items. Iowa keeps asking Virginia whether it is there, waits up to a second for each
answer, and takes over after six in a row are missing.

We tried three rules for it. Two of them use a lease: a permission to sell that
runs out after six seconds unless it is renewed.

| How Iowa takes over                     | Units sold twice | Confirmed orders lost |
| --------------------------------------- | ---------------- | --------------------- |
| When Virginia stops answering           | 63               | 173                   |
| Only after Virginia's lease ran out     | 38               | 124                   |
| The lease, and each sale waits for Iowa | 0                | 0                     |

- **What breaks:** Iowa cannot tell a dead Virginia from a broken link. When it
  takes over on silence, both regions sell the same units. Virginia confirmed 173 sales after
  the split, and Iowa never got them. Iowa took over 6.1 s in and sold the same
  units again. Virginia had stopped at 3.6 s, because its connections were
  blocked, so 63 is a low figure. A second run gave 106.
- **Fix:** a small server in a third place, the witness, says who may sell. It gives
  one region the lease, and that region renews it every second. A region sells only while its lease holds, and
  counts the lease from the moment it asked, so it gives up no later than the
  witness frees it. Iowa takes over only after it gets the lease.
- **Cost:** while the links are broken, Virginia's shoppers cannot buy.

If only the link to Iowa breaks, Virginia keeps the lease, and its orders wait for
Tokyo instead.

> **Common mistake:** saying the lease alone stops the double sale. It stops two
> regions selling at once. It does not stop Iowa from selling a unit Virginia
> sold in its last seconds, because that sale had not reached Iowa. Only the
> lease together with commits that wait for Iowa sold nothing twice and lost
> nothing.

Some data can be changed in every region and merged later. A cart is one: if
both regions add a product, the cart has both. Stock, a gift card balance and a
username are not, because both sides cannot keep what they did.

## Other designs that work

- **A database that spans regions.** Spanner in a multi-region layout, and CockroachDB when set
  to survive a region, spread five copies over three regions and commit when
  three agree. Every write pays the round trip to
  the nearest majority, the same price as waiting for Iowa.
- **Each region owns its own items.** Stock for Japan's warehouse lives in
  Tokyo, so an order there is local. An item sold everywhere still needs one
  owner.
- **Sell a little more than you have.** Some shops accept the rare double sale
  and cancel one order. That is a business choice; write it down.

## Say it in a minute

"The time in Tokyo is distance, so I count round trips. The page becomes one
statement, and it reads from a copy in Tokyo. For a few seconds after an order,
that shopper reads from Virginia, so they see it. Virginia owns the stock, and
each order waits for Iowa or Tokyo, whichever answers first, about 29 ms, so a
lost Virginia loses no confirmed order. A witness in a third place gives a lease to one region, and
only the holder sells. When the network splits, Virginia stops when its lease
runs out, and Iowa starts only then. Every confirmed sale is in Iowa or Tokyo, so it
first catches up with whichever is ahead, and sells from the true stock."

Now say it yourself in [the practice question](https://lab.rising.sh/problems/multi-region/).

## Built and measured

We ran three Postgres servers as Virginia, Iowa and Tokyo, with links that add
the measured round trips between the Azure regions, and cut those links. The
code, the results and the guesses the numbers proved wrong are in the
[multi-region experiment](../../../../experiments/multi-region/).
