---
title: Design a URL shortener
summary: Send visitors on from a short code, through a viral link, a lost cache and a stopped database.
source: https://lab.rising.sh/practice/url-shortener/
started: 2026-12-12
question: url-shortener
status: done
lesson: Keep the answer "expired" in the cache. Dropping a link when it expires sends its visitors to the database.
---

## Brief

The question asks for the link service behind a marketing platform. Customers
paste a long URL and share a short one. They can choose the code themselves,
and a campaign's links often stop working on a set date.

The scale is 1 billion stored links, 100 million opens a day, and 100 opens for
every link created.

## Design

The [lesson](../../skills/system-design/references/lessons/url-shortener.md) goes
through the design step by step, with diagrams. In short:

- Twenty servers lease blocks of 1,000 numbers from a Postgres sequence. Each
  number is shuffled and written as seven base62 characters.
- An open looks in the server's memory, then Redis, then Postgres.
- A link carries its expiry, and every open compares it with the clock.
- Each server may run only a few Postgres reads at once. An open over that cap
  gets a 503 with `Retry-After`.

The lesson was written first and gave its capacity figures as estimates. This
experiment builds the design and checks them.

## Build

`src/` is the service:

- `shuffle.ts`, `base62.ts` and `codes.ts`: numbers into codes, and the leased
  blocks.
- `links.ts`: finds and creates links through the three tiers.
- `local-cache.ts`, `shared-cache.ts` and `store.ts`: one file for each tier.
- `single-flight.ts` and `read-cap.ts`: one lookup per code at a time, and the
  limit on Postgres reads.
- `server.ts`: `POST /urls` and `GET /{code}`.

`bun test` drives the two endpoints with the stores and the clock faked.
`bun run measure` starts a real Postgres and Redis in Docker, stores 2 million
links, runs every load in `bench/`, and writes `results.json` and the charts.

```sh
cd experiments/url-shortener
bun test
bun run measure
```

## Measurements

| Claim in the first draft of the lesson | Measured |
| --- | --- |
| Generated codes never meet | 100,800 codes from 20 servers, all different |
| One creator wins an alias | 200 races between 20 servers, one winner each |
| A viral link costs Redis 4 reads a second | 4 a second at 50,000 opens a second; 20 Postgres reads in 20 seconds |
| One server handles 2,500 opens a second | p99 of 3 ms on one viral link, 9 ms on a mix of links |
| Popular links work while Postgres is stopped | 95% of opens redirected, with the popular half of the links in Redis; every create got a 503 |
| 95% of opens hit Redis | **Wrong.** About 75% with a one-day entry |
| A cache entry should end when the link expires | **Wrong.** It sends later opens to Postgres |
| A cached "not found" absorbs a bot's random codes | **Wrong.** It absorbs only repeats of one code |
| Each server may run ten Postgres reads at once | **Wrong.** Twenty servers pass Postgres's limit of 100 connections |
| Without the cap, everyone sees an error | **Wrong.** Nobody did; they waited |

### Expired links

A thousand links of one campaign expire at the same moment, and people keep
opening them, 2,000 times a second.

![Postgres reads a second before and after the links expire](charts/expired-campaign.svg)

Both versions start answering 410 on time, because each open checks the clock.
The first draft ended the Redis entry at the expiry. From then on no cache held the
link, so about 1,340 opens a second read Postgres, for as long as people kept
clicking. With the entry kept for its normal day, Redis went on answering and
Postgres saw nothing.

### The hit rate

The test ran 5,000 opens a second over 2 million links. The link at rank *n*
was opened 1/*n* as often as the first. Redis entries lived 10 seconds. The
measured hit rate was 57.3%, and a formula for the same setup gives 57.5%. The
table uses that formula at the size in the brief:

| Entry lives | Hit rate | Postgres reads a second | Entries in Redis |
| --- | --- | --- | --- |
| 1 hour | 60% | 464 | 1.7 million |
| 1 day | 75% | 292 | 25 million |
| 7 days | 84% | 187 | 113 million |
| 30 days | 90% | 114 | 295 million |

The table is a model. Real links may be more or less concentrated than 1/*n*.

### Codes that do not exist

A bot sends 2,000 opens a second for ten seconds. When it repeats one unknown
code, 20,000 opens cost 23 Postgres reads. When every code is new, 20,000 opens
cost 20,000 reads. A cached answer helps only when someone asks again.

### Redis loses its entries

At 20,000 opens a second, Redis is emptied at second 10. Every setup ran three
times. Other work slowed the machine in round 3, and in round 1 of the second
row.

| Setup | Opens refused, rounds 1 to 3 | p99 wait, rounds 1 to 3 |
| --- | --- | --- |
| 10 reads a server, Postgres allows 100 connections | 12%, 13%, 31% | 154, 164, 255 ms |
| 10 reads a server, Postgres allows 250 | 14%, 1%, 36% | 146, 45, 566 ms |
| 4 reads a server | 1.4%, 1.1%, 8.5% | 27, 31, 37 ms |
| No cap | none | 60 ms, 52 ms, 55 s |
| 4 reads a server, slow Postgres | 21%, 21%, 38% | 87, 88, 454 ms |
| No cap, slow Postgres | none | 24, 66, 41 s |

The last four setups hold 4 connections a server, so "no cap" means that opens
queue for a connection without limit. A slow Postgres is one limited to a
quarter of a core.

![The slowest waits after Redis loses every entry, with a slow Postgres](charts/redis-emptied.svg)

With a healthy Postgres the cap refused about 1% of opens and gained little.
With a slow one, it refused 21% and kept p99 under 100 ms in the two quiet
rounds. Without it, everyone got an answer, and the slowest 1% waited 24 seconds
or more. Few visitors wait that long for a redirect.

### Redis stops answering

Redis is paused for ten seconds at 2,000 opens a second, so calls to it hang.
With a 5 ms timeout, p99 stayed near 13 ms and never passed 21 ms. With 50 ms it
passed 100 ms, because an open that misses calls Redis twice: once to read and
once to write. No open failed in either run.

### What these numbers do not show

- Everything ran on one four-core machine (Intel i5-6500): the twenty servers
  and the load in one process, beside Postgres and Redis. Other work ran on it
  too. Compare the setups with each other, and do not copy the latencies.
- Only the test of one server sent real HTTP requests. The others called the
  servers' request handlers directly.
- The results come from two sittings. The runs that empty Redis are from the
  second.
- The test stored 2 million links, not 1 billion.

## Comparison

A reviewer marked our design and passed every step. Their notes were about the
diagrams: one showed two sources of ids, and another drew the expiry check twice.

A reference design has the same shape: a shared counter written in base62,
Postgres, Redis in front of it, a 302, and a 410 after expiry. It accepts that a
cached link can redirect for a moment after it expires. This design checks the
clock on every open.

The reviewer praised two ideas that the build then broke: ending a cache entry at
the link's expiry, and caching "not found" against a bot. Both sound right in an
interview. The load showed where they stop working.

A test found one more bug. A visitor opens a code that does not exist yet, and
the lookup starts. The creator then stores the link and gets the 201. A second
visitor arrives and joins the first lookup, which answers "not found" for a link
that exists. The service now repeats the lookup once when a joined one finds
nothing.

## Lesson

A cache can keep an answer past the moment it changes, when the entry holds
enough to work out the new one. A link's expiry is known from the start, so one
entry gives "redirect" before it and "expired" after. Dropping the entry at that
moment empties the cache for exactly the links people are still opening.

A cap does not make a system faster. It chooses who pays: some visitors get an
error at once, or everybody waits. Say which one you want before adding it.
