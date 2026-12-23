---
title: A shop in several regions
level: advanced
summary: A shop runs in Virginia and its shoppers are worldwide. Serve them from nearby, lose a whole region, and say what is lost and what sells twice.
brief: >-
  An online shop runs from one region, Virginia. A third of its shoppers are in
  Japan, and its pages feel slow there. The owner also asks what happens on the
  day Virginia goes dark. Design where the data lives, how a shopper far away
  gets a fast page, what a region loses when it is gone, and how the last unit
  of an item is never sold twice while two regions cannot reach each other.
scale:
  - figure: "10,000"
    label: products, each with a seller, reviews and a stock count
  - figure: 162 ms
    label: a round trip from Tokyo to Virginia
  - figure: 29 ms
    label: a round trip from Iowa to Virginia
  - figure: "1,000"
    label: orders a second at the busiest hour
functional:
  - Show a product page with its seller, reviews, rating and stock.
  - Place an order and take one unit of stock.
  - Keep selling when one region is gone.
nonFunctional:
  - A product page in Tokyo loads about as fast as one in Virginia.
  - A shopper sees their own order right after placing it.
  - The owner knows in advance how many orders a lost region may take with it.
  - No unit of stock is sold twice.
outOfScope:
  - Payments. The payment provider keeps its own list of charges.
  - Search, and the pictures. A CDN serves them.
  - Moving a shopper's account between regions.
concepts:
  - replication
  - dependency-failure
  - crdts
lesson: multi-region
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say which requests any region may answer alone, and which ones all regions
      must agree on. Then say what the owner needs to know about the day
      Virginia is lost.
    points:
      - id: reads-writes
        required: true
        text: Splits reads from writes.
        ask: Which requests can any region answer, and which must agree with every other region?
        answer: A product page is a read, and any copy can answer it. An order takes a unit of stock, and only one place may decide that.
      - id: lost-day
        required: true
        text: Names the day a region is lost.
        ask: The owner asks what happens when Virginia goes dark. What two things do they want to know?
        answer: How long the shop cannot sell, and how many orders that were confirmed are gone.
  - kind: non-functional
    minutes: 4
    prompt: >-
      Work out where the time goes when a page in Tokyo makes six queries to
      Virginia, one after another. Say what a shopper can see just after
      ordering if a copy answers. Then say what may be lost with a region, as a
      time.
    points:
      - id: distance-is-trips
        required: true
        text: Counts round trips, not server time.
        ask: A page in Tokyo makes six queries to Virginia, one after another. Where does the time go?
        answer: Six trips of 162 ms. The database needs a few milliseconds of each, so faster servers change almost nothing.
      - id: own-write
        required: true
        text: Sees the stale read of one's own order.
        ask: The shopper in Tokyo places an order and reloads the page from the copy in Tokyo. What can they see?
        answer: The page without their order, because the copy has not received it yet.
        concept: replication
      - id: loss-budget
        required: true
        text: Agrees on what may be lost.
        ask: A copy that does not hold up each commit is always a little behind. What do you agree with the owner?
        answer: How many seconds of orders a lost region may take with it, and where they are found again, such as in the payment provider's list.
  - kind: entities
    minutes: 2
    prompt: >-
      Name the data the shop keeps. For the stock count, say which region may
      change it, and what the other regions hold.
    points:
      - id: one-writer
        required: true
        text: One region owns the stock.
        ask: Where does the stock count live, and where do the copies live?
        answer: The stock and the orders are written in one region, Virginia. Iowa and Tokyo hold copies that follow it, and serve reads.
        concept: replication
      - id: order-region
        required: false
        text: An order records where it was taken.
        answer: Each order keeps the region that took it and the time of its commit, so after a split the two sides can be added up.
  - kind: design
    title: A fast page in Tokyo
    minutes: 5
    scenario: >-
      The product page makes six queries, each waiting for the one before. The
      database is in Virginia and a copy of it is in Tokyo.
    prompt: >-
      First keep the database in Virginia, and say how the code can make fewer
      trips. Then use the copy in Tokyo, and say what it gives. Last, say how a
      shopper sees the order they have just placed.
    points:
      - id: one-statement
        required: true
        text: Joins the queries into one trip.
        ask: The page must still go to Virginia. What do you change in the code?
        answer: Ask for the whole page in one statement, so it costs one round trip and not six. Measured from Tokyo, six queries took 983 ms and one statement 166 ms.
      - id: read-nearby
        required: true
        text: Reads from the copy nearby.
        ask: What does the copy in Tokyo give the page?
        answer: The same page in a few milliseconds, 1.3 ms measured, because no request crosses the ocean.
        concept: replication
      - id: reuse-connection
        required: false
        text: Keeps connections open.
        answer: A new connection to Virginia costs several round trips before the first query. Measured, a page on a new connection took 2,290 ms, against 983 ms on an open one.
      - id: read-own-from-home
        required: true
        text: Reads one's own write from where it was written.
        ask: How does the shopper see their own order right after placing it?
        answer: For a short while after a write, read that shopper's pages from Virginia. Or wait until Tokyo has applied the write before answering. Measured, 200 of 200 reads from the copy missed the order. Waiting for Tokyo to apply it missed none and took 333 ms, two round trips.
  - kind: design
    title: What a commit waits for
    minutes: 5
    scenario: >-
      Virginia can answer an order as soon as it is on its own disk, or wait
      until a copy in Iowa or in Tokyo has it too.
    prompt: >-
      Work out what each order costs in time if Virginia waits for Iowa, and if
      it waits for Tokyo. Then choose what it waits for, and say what you gain
      and give up.
    points:
      - id: wait-costs-distance
        required: true
        text: Knows a waiting commit pays the round trip.
        ask: What does each order cost if Virginia waits for Iowa, and if it waits for Tokyo?
        answer: The round trip to that copy on every commit. Measured, 2.3 ms with no copy, 33.5 ms waiting for Iowa and 170 ms waiting for Tokyo.
        concept: replication
      - id: nearest-copy
        required: true
        text: Waits for the nearest copy in another region.
        ask: Which copy should Virginia wait for?
        answer: The nearest one far enough away not to fail with Virginia. Iowa is 29 ms away and in another region. Waiting for Tokyo makes every order cost the ocean.
      - id: any-of
        required: false
        text: Waits for the first of several copies.
        answer: Wait for any one of two copies, so one slow copy does not hold every order. Measured, the first of Iowa and Tokyo took 33.5 ms, and both took 170 ms.
  - kind: deep-dive
    title: Virginia is gone
    minutes: 6
    prompt: >-
      Orders arrive at 1,000 a second. Virginia goes dark. A copy takes over.
      Which orders that shoppers saw confirmed are missing afterwards? What would
      you change so that none are, and what does it cost?
    points:
      - id: async-loses
        required: true
        text: Knows a copy that lags loses the orders on the way.
        ask: Virginia did not wait for the copy. What is missing when the copy takes over?
        answer: The orders Virginia had confirmed that had not yet reached the copy. Measured, Iowa lost 17 confirmed orders and Tokyo, further away, lost 85.
        concept: replication
      - id: sync-keeps
        required: true
        text: Knows a waiting commit loses nothing.
        ask: Virginia waited for Iowa on every order. What is lost?
        answer: Nothing that was confirmed. An order Iowa did not have was never answered. Measured, none was lost. The cost was the wait. With 32 connections, 1,082 of 10,000 orders were still unconfirmed when Virginia went.
      - id: takeover-time
        required: false
        text: Counts the time to take over.
        answer: Promoting the copy took 106 ms. Most of the outage is deciding that Virginia is gone, not the promotion.
  - kind: deep-dive
    title: The network splits
    minutes: 7
    prompt: >-
      Virginia loses its links to every other region. All regions are healthy and
      their shoppers keep buying. Iowa no longer hears Virginia and takes over.
      Some items have one unit left. Say what goes wrong, how you make sure only
      one region sells, and what each sale must wait for.
    points:
      - id: split-brain
        required: true
        text: Sees two regions selling the same stock.
        ask: What happens when Iowa takes over because Virginia went quiet?
        answer: Both regions sell. The last units go twice, and the orders Virginia takes during the split are lost when the two meet again. Measured over a 30 s split, 63 units sold twice and 173 confirmed orders were lost.
        concept: dependency-failure
      - id: lease
        required: true
        text: A third place hands out the right to sell.
        ask: How do you make sure only one region sells at a time?
        answer: A witness in a third place gives a lease of a few seconds to one region. A region sells only while its lease holds, and Iowa takes over only after Virginia's lease has run out. Virginia stops selling when it cannot renew.
      - id: lease-not-enough
        required: true
        text: Knows a lease alone still loses the orders on the way.
        ask: With the lease, Iowa takes over only after Virginia stopped. Why can a unit still sell twice?
        answer: Virginia's last orders had not reached Iowa. Iowa sees those units as still in stock and sells them again. Measured, 38 sold twice. With the lease and every sale waiting for Iowa, none were.
      - id: merge-instead
        required: false
        text: Lets some data merge instead.
        answer: A cart can live in every region and merge later, because both sides' changes can be kept. Stock, gift card balances and usernames cannot.
        concept: crdts
---

Shoppers read from the **copy** nearest them. Every order goes to the region
that holds the **lease** from a witness in a third place. That region answers once
Iowa or Tokyo has the order too, whichever is first.

```mermaid
flowchart LR
  T[Shopper in Tokyo] -->|pages| TC[(Copy, Tokyo)]
  T -->|orders, one trip| V[(Virginia)]
  I[Shopper in Iowa] -->|orders| V
  V -->|waits for one of the two| IC[(Copy, Iowa)]
  V -->|waits for one of the two| TC
  W[Witness] -->|lease| V
```

## Reading nearby

The product page is one statement, so a page that must go to Virginia costs one
round trip. Pages come from the copy in the shopper's region. For a few seconds
after an order, that shopper's pages come from Virginia, so they see it.

## Writing

Virginia owns the stock and takes every order. Each commit waits until Iowa or
Tokyo has it. Iowa is nearer and nearly always answers first. That adds its 29 ms
round trip to each order and means a confirmed order
survives the loss of Virginia.

## Losing a region

The copy that is furthest ahead has every confirmed order, so it takes over with
nothing missing. That is nearly always Iowa. Tokyo is about 85 ms behind.

## Splits

Virginia sells only while the witness backs it. When its links break, Virginia
cannot renew, and stops selling when its lease runs out. The witness gives the
lease to Iowa only then, so the two never sell at once. Every sale waited for Iowa
or Tokyo, so Iowa first catches up with Tokyo and then starts from the true stock.

## Trade-offs

- Each order costs a round trip to Iowa.
- An order from Tokyo still crosses the ocean once.
- While the network is split, the side without the lease does not sell.
