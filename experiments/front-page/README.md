---
title: A front page for a million users
summary: How many people one server can carry, and which change to the design decides it.
source: https://github.com/arjaythedev/million-users-challenge
started: 2026-12-12
question: front-page
status: done
lesson: Test with the data of a popular day, and decide what may be a second old. Faster compression carried almost nobody extra.
---

## Brief

Two open challenges by arjaythedev ask how many people one server can carry. The
[million users challenge](https://github.com/arjaythedev/million-users-challenge)
gives each entry a large server and a Postgres machine. The
[twelve dollar server challenge](https://github.com/arjaythedev/twelve-dollar-server-challenge)
gives it one small machine. Both serve a feed of posts with like counts, and
compare languages and frameworks under fixed rules. One rule forbids keeping an
answer from one request to the next.

This experiment takes their way of counting people and asks another question.
With the language fixed, which design decisions matter, and by how much? It also
breaks their rule on purpose, to see what the rule is worth.

A million people are online. Each opens a page every 25 seconds, and likes one
post for every 15 pages. That is 42,667 requests a second: 20,000 front pages,
20,000 posts and 2,667 likes.

A design passes a load when p95 stays under 500 ms, p99 stays under 1 second and
fewer than 1% of requests fail.

## Design

The [lesson](../../skills/system-design/references/lessons/front-page.md) walks the
design with diagrams. We built it in steps, and each step changes one thing:

1. **Count likes on every page.** A like is one row, and pages count the rows.
2. **Keep a total on the post.** The like and the total change in one
   transaction.
3. **Store likes in groups.** Each process sends one transaction at a time, with
   every like that waits.
4. **Compress faster.** gzip at level 1, with a faster library, instead of the
   default level 6.
5. **Keep pages for 1 second.** Each process keeps the finished, compressed
   page.

The predictions below were written before the first run.

## Build

`src/` is the service:

- `server.ts`: the four endpoints.
- `pages.ts` and `kept.ts`: fresh pages, and pages kept for a short time.
- `batcher.ts`: groups the likes that wait.
- `postgres-store.ts` and `sqlite-store.ts`: the two databases.
- `encoding.ts`: the compressions.

`bun test` drives the endpoints with a real SQLite store and a fake clock.
`bench/` copies a seeded Postgres database for every probe, starts the server as
separate processes, and sends requests at a fixed rate, whether or not the
answers have arrived. It doubles the rate until a probe fails, then narrows the
gap to 5%.

```sh
cd experiments/front-page
bun test
bun run measure   # as root, on Linux with Postgres 18
```

## Measurements

The machine has 24 virtual CPUs (AMD EPYC 7B13): 8 for the server, 8 for
Postgres and 8 for the load. The site has 1 million people and 20,000 posts. Each
of the 20 newest posts has 50,000 likes. Everything ran twice, each time on a
fresh machine of the same kind, and the tables show both runs.

| Prediction, written before the first run | Measured |
| --- | --- |
| Counting 50,000 likes per post stops at 6,000 people | 3,000 |
| With new posts, the same code passes 30,000 requests a second | **Wrong.** About 6,400 |
| One transaction per like stops at 490,000 people | 427,000 to 446,000 |
| One post takes 370 likes a second that way | **Wrong.** 640 to 760 |
| Once likes are grouped, the server's CPU is the limit | **Wrong.** Postgres is |
| Faster gzip adds a third more requests | **Wrong.** 4% at most |
| Pages kept for 1 second pass 200,000 requests a second | 245,000 |
| SQLite on one CPU passes 8,000 a second, or 20,000 with kept pages | **Wrong.** 13,500 and 58,700 |
| A million connections cost 6 KB each | 4.3 KB |

### What each step is worth

![People online that one server carries at each step](charts/people-served.svg)

| Step | People online | Requests a second | Server CPU, µs each | Postgres CPU, µs each |
| --- | --- | --- | --- | --- |
| Count likes, new posts with 4 likes | 151,000 | 6,442 | 243 / 244 | 1,009 / 975 |
| Count likes, popular posts | 3,000 | 130 | 738 / 700 | 56,669 / 56,931 |
| Total on the post | 446,000 / 427,000 | 19,027 / 18,220 | 218 / 219 | 188 / 180 |
| Likes in groups | 783,000 / 750,000 | 33,417 / 32,000 | 187 / 199 | 201 / 194 |
| Faster gzip | 783,000 | 33,417 | 149 / 154 | 196 / 186 |
| Pages kept 1 second | 5,746,000 | 245,146 | 24 | 5 |

A million people need 42,667 requests a second.

**Counting.** With 50,000 likes on a post, a request cost Postgres 57 ms of CPU
on average. The same code looked 50 times better on new posts. A test on an
empty site would have passed it.

**A total on the post.** This step fails suddenly. At its best rate p99 was 9 ms
in one run and 6 ms in the other. With 4% more requests, half of them took over
2 seconds, both times. Each like that waits for the row of the top post holds
one of the 64 Postgres connections, and then the pages have none.

**Groups and gzip.** Groups moved the limit to the CPU of Postgres. Faster gzip
then saved a fifth of the server's CPU, but the server was not what had run out.
It carried nobody extra in one run. In the other it carried 4% more, which is the
smallest difference our search can see.

**Kept pages.** Postgres did 5 µs of work for each request instead of about 200.
The limit came with about 6 of the server's 8 cores in use, and we did not find
what held it there. This rate belongs to far more than a million people, but the
test sent it over 4,000 connections.

### A thousand people like one post

A thousand people like at the same time, and each likes again when the last one
is stored. The numbers are likes a second.

| Method | One post | Twenty posts |
| --- | --- | --- |
| Store the like, count later | 19,534 / 19,755 | 20,311 / 20,581 |
| Add one, one transaction each | 755 / 643 | 5,948 / 5,502 |
| Waiting likes together | 70,200 / 71,000 | 61,400 / 61,800 |

At a million people the site gets 2,667 likes a second, and 741 of them go to
the top post. With one transaction for each like, one run just reached that and
the other fell short, on a machine that does nothing else. Groups leave room for 90 times more.

### Compression

Bytes sent, and the CPU time to write and compress one page:

| | Front page | Time | Post | Time |
| --- | --- | --- | --- | --- |
| gzip, level 6 | 2,235 | 68 / 71 µs | 1,250 | 34 µs |
| gzip, level 1 | 2,252 | 42 / 41 µs | 1,253 | 20 µs |
| zstd, level 1 | 2,235 | 38 µs | 1,272 | 15 µs |
| Not compressed | 6,000 | 18 µs | 2,458 | 4 µs |

Compression cuts the front page to about a third. Over both pages it saves about
100 MB a second for a million people.

With fresh pages the choice hardly changed how many people the server carried,
because Postgres was the limit. Requests a second in the two runs:

| | Run 1 | Run 2 |
| --- | --- | --- |
| gzip, level 6 | 33,417 | 32,000 |
| gzip, level 1 | 33,417 | 33,417 |
| zstd, level 1 | 33,417 | 34,896 |
| Not compressed | 34,896 | 30,643 |

Sending pages without compression came first in one run and last in the other, so
differences this small say nothing about the compression. With kept pages it
matters even less, because each process compresses a page once a second.

### More processes

| Processes | People online | Requests a second | Server CPU, µs each | Postgres CPU, µs each |
| --- | --- | --- | --- | --- |
| 1 | 289,000 | 12,338 | 93 / 92 | 167 |
| 2 | 530,000 / 508,000 | 22,627 / 21,668 | 100 / 95 | 152 / 172 |
| 4 | 931,000 / 973,000 | 39,740 / 41,499 | 107 / 103 | 158 / 154 |
| 8 | 783,000 | 33,417 | 149 / 154 | 196 / 186 |

These servers read every page from Postgres. Four processes carried more people
than eight. Up to four, the server was the limit: each process used a whole core.
With eight it was Postgres, where each request then cost over a fifth more. We
did not measure why. Fewer processes make larger groups of likes, which is one
likely part of it.

More processes help only until something they share is full.

### A million connections

The last design, at the rate of a million people, over more and more open
connections:

| Connections open | p95 | p99 | Server cores | Postgres cores |
| --- | --- | --- | --- | --- |
| 1,000 | 15 / 14 ms | 48 / 46 ms | 1.9 | 0.7 |
| 10,000 | 14 ms | 50 / 46 ms | 2.0 / 1.9 | 0.7 |
| 100,000 | 14 ms | 47 / 44 ms | 2.0 | 0.6 |
| 1,000,000 | 14 / 16 ms | 47 / 54 ms | 2.0 | 0.7 / 0.6 |
| 1,000,000 for five minutes | 13 ms | 42 ms | 1.9 | 0.6 / 0.7 |

Open connections that send nothing cost no CPU. A thousand times more of them
hardly changed the delay or the cores.

They cost memory. Each one takes 3.9 KB in the server's kernel and 0.4 KB in the
service, so a million need a little over 4 GB.

In the five-minute test an editor published a post every 10 seconds. The server
answered 12.8 million requests in each run, and none failed.

### One CPU and SQLite

One process, one virtual CPU, and SQLite in the same process:

| | People online | Requests a second | CPU, µs each |
| --- | --- | --- | --- |
| Fresh pages | 315,000 | 13,455 | 72 |
| Pages kept 1 second | 1,376,000 | 58,688 | 17 |

Without Postgres there is no second machine and no trip to it, so one CPU went
further than we thought. With kept pages it passed the rate of a million people,
over 4,000 connections. We did not test it with a million.

### What these numbers do not show

- The server, Postgres and the load shared one machine, so no request crossed a
  real network. Real readers add their own delay, and Postgres on another
  machine adds some to each query.
- The machine is rented and virtual. Compare the steps with each other, and do
  not compare them with the tables of the two challenges.
- Each probe measured 10 seconds. Only the last test ran for five minutes.
- The server ran without TLS, which costs CPU for each connection and byte.
- One like per 15 pages and the 1/_n_ spread over posts are our assumptions.
- Only the last two tests opened a connection for each person. The others sent
  the same rate over 4,000.

## Comparison

The million users challenge shows what the code is worth when the design is
fixed. Every entry reads Postgres for each request, on a server with 16 virtual
CPUs. Its
[six starting examples](https://github.com/arjaythedev/million-users-challenge/tree/main/examples)
use the common framework of each language and carry 213,000 to 665,000 people. A
different gzip library and one network setting took the Go example from 248,000
to 650,000. Entries written by hand for the challenge reach its ceiling of a
million.

So the code was worth three to five times there. In our test, keeping a page for
one second was worth more than seven times, and it is a file of 28 lines.

The comparison goes no further than that. The machines differ, our Postgres
shared the server's machine, and the challenge forbids kept pages for a good
reason. With them, the entries would hardly touch the database.

## Lesson

1. Test with popular data. Our first version passed 50 times more requests on
   new posts than on posts with 50,000 likes.
2. Find what is full before you make anything faster. Faster gzip did its job
   and changed almost nothing, because Postgres was the limit.
3. A lock shows up as a cliff. The version with one transaction per like had a
   p99 under 10 ms, and 4% more load took it past 3 seconds.
4. Ask what may be a second old. Once the total was on the post, no other change
   came close to keeping the page.
