---
title: Capacity arithmetic
family: load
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

Divide the CPU you have by the requests you must serve. The result is a budget:

> 8 cores ÷ 42,667 requests a second = 187 µs of CPU for each request

A request that costs more than its budget needs more cores or less work. Make
one budget for the servers and another for the database, because they run on
different CPUs.

These are costs from our [front page test](../lessons/front-page.md), on one machine.
Yours will differ, but the order will not:

| Work | CPU |
| --- | --- |
| Answer from a page kept in memory, already compressed | 24 µs |
| Write and compress a 6 KB page, gzip level 1 | 42 µs |
| The same, gzip level 6 | 68 µs |
| A whole request that reads Postgres, on the server | 150 to 190 µs |
| The same request, inside Postgres | about 200 µs |
| A request that counts 50,000 likes per post, inside Postgres | 57,000 µs |

## Requests in flight

Multiply the rate by the time one request takes, and you get how many are in
progress at once. This is Little's law:

> 20,000 reads a second × 1 ms each = 20 reads in progress

So a pool of a few dozen database connections carries 20,000 reads a second. If
the same read slows to 50 ms, it needs 1,000 connections. The pool runs out, and
requests queue for a connection.

## Limits that are not CPU

A server can stop while its cores are free. Check these before you promise a
number of people:

- **Open files.** Each connection uses one, and a process has a limit.
- **Connection tracking.** A Linux firewall remembers each connection in a table
  of fixed size. When the table is full, the kernel drops new ones.
- **Memory per connection.** A connection that sends nothing still took about
  4 KB in our test, most of it in the kernel. A million of them need 4 GB.
- **Waiting for the disk.** A commit waits until its data is on disk. One commit
  at a time gives hundreds of commits a second, whatever the CPU does. See
  [hot counters](hot-counters.md).

## In the interview

Do the sums aloud before you draw a second server. "A million people online is
about 43,000 requests a second. On 8 cores that is 187 µs each. A page built
from the database costs more than that, and a page kept in memory costs less,
so I will decide what may be a second old." Then name the limit you expect to
meet next.
