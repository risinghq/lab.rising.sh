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
  the owner before the day comes. Losing none has a price: each order must wait until
  another region has it too.
- **Is there a third place to ask?** When two regions lose each other, someone else must say
  which one goes on. A small server in Amsterdam can, as the deep dives show.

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

All of it is written in Virginia. Every change goes into a list there, the log, and the
other regions follow that list to keep a copy. An order records the region that took it and
the time of its commit, so after a split the two sides can be added up.

## API

- `GET /products/{id}`: the whole page, from the nearest copy.
- `POST /orders` with `{item}`: takes one unit. One region sells at a time, and that
  is Virginia at first.

## Design: start with one region

```mermaid
flowchart LR
  A[Shoppers in America] --> V[(Shop and database, Virginia)]
  T[Shoppers in Tokyo] -->|162 ms there and back| V
```

This is the shop today. It works, and it has two weaknesses: Tokyo is far away, and
everything stops when Virginia does. A copy of the database in other regions helps with
both, so add one in Tokyo, near the shoppers, and one in Iowa, 29 ms from Virginia.

```mermaid
flowchart LR
  A[Shoppers in America] --> V[(Virginia, takes the orders)]
  T[Shoppers in Tokyo] -->|orders| V
  T -->|pages| K[(Copy in Tokyo)]
  V -->|changes| K
  V -->|changes| I[(Copy in Iowa)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class K,I new
```

A copy is always a moment behind. Every problem in this lesson comes from that moment, and
we take them one at a time: first the fast page, then the shopper who misses their own
order, then the orders that a lost region takes with it.

## Design: a page in Tokyo

The page asks for the product, its seller, five reviews, the rating, the stock, and four more products
of the seller. That is six queries, one after another.

- **What breaks:** each query crosses the ocean and back, so the page waits 983 ms for the database.
- **Fix:** read from the copy in Tokyo. The same six queries then take 1.3 ms.
- **Cost:** the copy may be a moment behind Virginia.

**Some pages must still read from Virginia.** The next section has one. Ask for such a page in one
statement, and it crosses the ocean once: 166 ms.

**Keep connections open.** A new connection to Virginia needs several round trips before its first
query, and the six queries then took 2,290 ms. So every region keeps a pool of open connections.

## Design: reading your own order

A shopper in Tokyo places an order in Virginia, then reloads the page from the
copy in Tokyo.

- **What breaks:** the copy has not received the order yet, and the shopper sees a
  page without it. In our test, nearly all of 200 reads right after the write missed it.
- **Fix:** for a few seconds after an order, read that shopper's pages from
  Virginia.
- **Cost:** one round trip for each of those pages.

> **A good place to stop the first time.** Pages are fast in Tokyo, and shoppers see their
> orders. The rest is about bad days: Virginia is lost, or the regions cannot reach each
> other. The first questions of the [drill](../quizzes/multi-region.md) cover what you have read.

## Design: what an order waits for

A database commits an order when it has stored it for good. Only then may the shop tell the
shopper "ordered". Stored where?

- **On Virginia's disk only.** The answer is quick. If Virginia burns down, the order is gone.
- **On a copy in another region too.** The order survives, and it waits for the distance.

One connection placed orders one after another:

| Virginia waits for | Median wait of an order |
| ------------------ | ----------------------- |
| No copy            | 2.3 ms                  |
| Iowa               | 33.5 ms                 |
| Tokyo              | 170 ms                  |

A waiting order pays the round trip to the copy. So wait for a near one that does not fail
together with Virginia, and that is Iowa.

**And if Iowa is the one that is lost?** Then every order would wait for nothing. So let an order
wait for Iowa or Tokyo, whichever answers first. That also took 33.5 ms, because Iowa is nearly
always first. When Iowa is gone, sales go on, at Tokyo's 170 ms.

## Deep dive: Virginia is gone

Orders arrive at 1,000 a second, and Virginia goes dark. A copy has to take over: it stops
following and starts to take orders itself. This is called promoting the copy.

We tried it, and counted the orders that Virginia had confirmed and the copy did not have:

| Copy that takes over          | Confirmed orders lost |
| ----------------------------- | --------------------- |
| Iowa, Virginia does not wait  | 17                    |
| Tokyo, Virginia does not wait | 85                    |
| Iowa, Virginia waits for it   | 0                     |

- **What breaks:** if orders do not wait, those still on the way to the copy are lost. The further
  away the copy is, the more are on the way.
- **Fix:** every order waits for Iowa or Tokyo, as above. A confirmed order is then in two
  regions. At a takeover, promote the copy that has more of the orders. The services in every region then send
  their orders to its address.
- **Cost:** about 30 ms on every order. Waiting orders also hold more connections open, as
  [the further page](../further/multi-region.md) works out.

The promotion itself took 106 ms. Deciding that Virginia is really gone takes longer, and the
next deep dive shows why that is hard.

## Deep dive: Virginia comes back

Orders now go to Iowa. A day later Virginia starts again, and it still thinks that it is in charge.

- **What breaks:** it may hold orders that Iowa never got. Nobody told those shoppers "ordered", but
  the payment provider may have charged them.
- **Fix:** Virginia drops those rows, lists them for support, and joins as a copy.
- **Before the bad day:** write down how such orders are found in the payment provider's list, and
  who enters them again. If you chose not to wait for a copy, the lost orders are found the same way.

Then practise it. Move the sales to Iowa on purpose twice a year, on a quiet day. That is how you
find out that a login or a key only existed in Virginia.

## Deep dive: the network splits

Now Virginia is not dead. Only its links to every other place are broken, for 30 seconds.

- **What breaks:** from Iowa, this looks exactly like a dead Virginia: no answer. So Iowa takes over
  after six seconds of silence. But Virginia is still selling. In our test, each
  side sold 50 units a second from 100 items with 20 units each. We counted 63 units sold twice.

So silence is not enough to take over. The next two sections repair this in two steps, and it needs
both.

## Deep dive: only one region may sell

**Fix, first step:** ask a third place. A small server in Amsterdam, the witness, says who may sell.
It lends that right to one region for six seconds, and the region renews it every second. Such a
right with an end is called a lease.

| Seconds after the split | Virginia                                    | Iowa                           |
| ----------------------- | ------------------------------------------- | ------------------------------ |
| 0                       | Cannot reach the witness, still has a lease | Asks for the lease, is refused |
| Up to 6                 | Its lease runs out, and it stops selling    | Still refused                  |
| Just after 6            | Stopped                                     | Gets the lease and starts      |

The two never sell at the same time. A region counts its lease from the moment it asked, so it
always stops before the witness lends the right to the other.

## Deep dive: the new region must know every sale

**What still breaks:** with the lease alone, 38 units were sold twice. Virginia's last sales had not
reached Iowa, so Iowa saw those units as still in stock.

**Fix, second step:** Virginia tells a shopper "ordered" only when another region has the sale. This
is the wait from above, and it now does a second job. During the split no copy can answer, so
Virginia confirms nothing that the others do not know.

| Rule                                 | Units sold twice | Confirmed orders lost |
| ------------------------------------ | ---------------- | --------------------- |
| Take over when Virginia is silent    | 63               | 173                   |
| The lease                            | 38               | 124                   |
| The lease, and each sale waits       | 0                | 0                     |

The first two rows vary: a second run sold 106 and 56 units twice. The 173 are all that Virginia sold
after the split. Its sales got stuck after 3.6 seconds, so with more connections it would lose more.

**Cost:** while the links are broken, Virginia's shoppers cannot buy.

> **Common mistake:** saying the lease alone stops the double sale. The table shows that it does not.

## Deep dive: the witness can fail too

- **What breaks:** with the witness down, no lease can be renewed. After six seconds nobody sells.
- **Fix:** run three witnesses in three places, and let two of them decide.
- **Cost:** two more small servers. We tested with one.

## Deep dive: before Iowa sells, it catches up

- **What breaks:** a sale waits for Iowa or Tokyo, whichever is first. So the last sales may be only
  in Tokyo.
- **Fix:** Iowa first fetches from Tokyo what it does not have, and then starts to sell.
- **Cost:** a moment longer without sales. We tested with Iowa alone and did not build this step.

## Deep dive: data that needs none of this

Some data can be changed in every region and merged later. A cart is one: if both regions add a
product, the cart has both.

Stock, a gift card balance and a username are not like that. Both sides cannot keep what they did,
so they need one region in charge.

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

"The time in Tokyo is distance, so I count round trips. The page reads
from a copy in Tokyo. A page that must read Virginia asks in one statement. For a few seconds after an order,
that shopper reads from Virginia, so they see it. Virginia owns the stock, and
each order waits for Iowa or Tokyo, whichever answers first, about 30 ms, so a
lost Virginia loses no confirmed order. A witness in a third place gives a lease to one region, and
only the holder sells. When the network splits, Virginia stops when its lease
runs out, and Iowa starts only then. Every confirmed sale is in Iowa or Tokyo, so it
first catches up with whichever is ahead, and sells from the true stock."

Now close the page and say it yourself.

## Built and measured

We ran three Postgres servers as Virginia, Iowa and Tokyo, with links that add
the measured round trips between the Azure regions, and cut those links. The
code, the results and the guesses the numbers proved wrong are in the
[multi-region experiment](../../../../experiments/multi-region/).

## Go further

[More on several regions](../further/multi-region.md) works out how many connections the
waiting orders need, how fast one popular item can sell, and what a real witness looks like.
