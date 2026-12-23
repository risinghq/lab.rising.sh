---
title: Capacity arithmetic
family: load
lesson: front-page
summary: Turn a number of people into requests a second, then into cores, before you add a server or a cache.
---

# Capacity arithmetic

"A million users" is not a load. It becomes one when you say how often each
person asks for something. Three short sums take you from people to cores, and
they show which part of the design needs work.

```mermaid
flowchart LR
  P[1M people online] -->|÷ 25 s between pages| R[40,000 pages/s]
  R -->|+ 1 like per 15 pages| T[42,667 requests/s]
  T -->|× CPU per request| C[Cores in use]
```

## People to requests

Ask two things: how many people are online at once, and how long each one waits
between requests. A reader who opens a page every 25 seconds sends 0.04 requests
a second. A million of them send 40,000.

A million people a _day_ is a much smaller load. If each opens 20 pages, that is
20 million pages over 86,400 seconds, about 230 a second on average. Say which
million you mean, then allow for a peak several times the average.

## Items to memory and disk

Multiply the number of items by the size of one. 10 million items of 200 bytes are
2 GB of memory. 500 new items a second of 1 kB are about 43 GB a day, 16 TB a year.

## Requests to cores

Some readers also press Like, once in 15 pages. That adds 2,667 requests to the 40,000. Suppose you have 8
cores. Each gives a million µs of work a second (a µs is a millionth of a second), so together they give 8
million. Divide that by the requests, and you get a budget:

> 8,000,000 µs ÷ 42,667 requests = 187 µs of CPU for each request

A request that costs more than its budget needs more cores or less work.
Make one budget for the servers and another for the database, because they run on
different CPUs.

## Compare the budget with real costs

These are costs from our [front page test](../lessons/front-page.md):

| Work | CPU |
| --- | --- |
| Answer from a page kept in memory | 24 µs on the server |
| Read the page from Postgres | about 200 µs on the server, and 200 µs in Postgres |
| Count 50,000 likes for each post | 57,000 µs in Postgres |

So on 8 cores, reading every page from Postgres is just over the budget. Counting likes on each page is far
beyond it.

> **A good place to stop the first time.** People to requests, items to disk, requests to cores: most
> interviews ask for no more. The rest is about connections and other limits.

## Requests in flight

Multiply the rate by the time one request takes, and you get how many are in
progress at once. This is Little's law:

> 20,000 reads a second × 1 ms each = 20 reads in progress

A server keeps some database connections open and lends one to each request. This is a pool. A few dozen
connections then carry 20,000 reads a second. If
the same read slows to 50 ms, it needs 1,000 connections. The pool runs out, and
requests queue for a connection.

## Too many open connections

A server can stop while its cores are free. Each connection takes memory and an open file, and both have
a limit. A connection that sends nothing took about 4 KB in our test, so a million of them need 4 GB.

## Waiting for the disk

A commit waits until its data is on disk. One commit at a time gives hundreds of commits a second,
whatever the CPU does. Many at once can share one disk write, and then a database reaches thousands. See [hot counters](hot-counters.md).

## In the interview

Do the sums aloud before you draw a second server. "A million people online open 40,000 pages a second,
and likes bring it to about 43,000 requests. On 8 cores that is 187 µs each. A page read from the
database costs a little more than that in Postgres alone, and a page kept in memory costs far less. So
I will decide what may be a second old." Then name the limit you expect to
meet next.
