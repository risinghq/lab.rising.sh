---
title: Web crawler
summary: Fetch a billion pages a month for a search engine, one request at a time for each site, with a seen list that fits in memory and a plan for when to come back.
---

# Worked example: web crawler

## The problem

A search engine needs pages. The crawler starts from a list of known
addresses, fetches each page, stores it, finds its links and fetches those in
turn. Most sites are small. A shop with 50,000 product pages may run on one modest
server, and it can go down when a crawler sends it many requests at once.

- Scale: a billion pages a month, and up to 2 seconds for a slow site to answer.
- Out of scope: the search index and ranking, running a page's scripts, pages
  behind a login.

Four questions change the design. Ask them, then state the answer you assume:

- **How fresh must pages be?** The whole set within a month, and pages that
  change often within a day.
- **How polite must it be?** One request at a time for each site, with a pause
  of at least a second, and whatever robots.txt asks.
- **Does it run a page's scripts?** No. It reads the HTML.
- **Which pages come first?** The starting list, then pages by how many links
  point to them. We keep the order simple here.

## Functional requirements

- Fetch pages from a list of starting addresses and follow their links.
- Store each page for the search index.
- Fetch a page again when it has likely changed.

## Non-functional requirements

- A billion pages in 30 days.
- No site gets more than one request at a time, with a pause between them.
- An endless site does not trap the crawler.

The arithmetic:

- 30 days are 2.6 million seconds, so a billion pages are **386 pages a
  second**.
- A page takes up to 2 seconds. Pages in progress are the rate times the wait:
  386 × 2 = **about 772 at once**.
- We measured 21,428 real HTML pages from Common Crawl. The mean page is
  185 KB, so a billion pages are **185 TB a month**, about 40 TB compressed,
  and they arrive at 71 MB a second, about 570 Mbit.
- The mean page holds 88 links, and we must look up each one to see whether we
  know it already. That is **about 34,000 lookups a second**.

> **Common mistake:** counting the links of a typical page. The middle page
> holds 43 links, but a few pages hold hundreds. The load is set by the mean,
> 88, which more than doubles the checks.

## Core entities

```mermaid
erDiagram
  SITE ||--o{ ADDRESS : "queue of"
  SITE ||--o{ PAGE : holds
  PAGE ||--o{ LINK : "links to"
  SITE {
    string host
    time next_allowed
    int pages_fetched
  }
  ADDRESS {
    string url
    int depth
  }
  PAGE {
    string url
    time fetched_at
    string content_hash
    float changes
    string stored_at
  }
```

- **Site**: a host with its own queue of addresses, the time it may be asked
  next and the pages fetched so far.
- **Address**: one link still to fetch, with how many steps it is from a
  starting page.
- **Page**: what was fetched, where the copy is stored, a hash of its content
  and how often that hash changed.

## API

The crawler is internal. Its parts ask each other:

- `next()`: the fetcher asks the frontier, the list of addresses still to
  fetch, for one whose site may be asked now.
- `done(address, result, links)`: the fetcher reports a page and its links.
- `seen(links)`: the frontier asks which links are new.
- `add(addresses)` and `block(site)`: an operator adds starting pages or stops
  a site.

## Design: fetching politely

Start with one queue of addresses. Hundreds of fetchers each take the next one, fetch
the page, store it and put its links at the end of the queue. This works until the
crawler finds the shop. Its 50,000 pages land in the queue one after another, so
hundreds of fetchers ask the same small server at once.

So the frontier, the list of addresses still to fetch, keeps a queue for each site.
A site has at most one page in progress, and its next page waits a pause after the
last one ended. The other sites keep the fetchers busy meanwhile.

```mermaid
flowchart LR
  F[Frontier, a queue per site] -->|next address| W[Fetchers]
  W -->|page| O[(Object storage)]
  W -->|links| F
```

A fetcher needs to know which site may be asked now. A heap, a list that always has
its smallest item on top, orders the waiting sites by the time each may be asked
again. The fetcher takes the site on top.

Before the first page of a site, the crawler fetches its robots.txt, keeps it
for a day, and drops the addresses it forbids.

We built the frontier and ran one crawler process against a made-up web of
20,000 sites, where every page answers after 2 seconds and counts any request
that comes before its site's pause has passed.

| Pages in progress | Expected a second | Measured a second |
| ----------------- | ----------------- | ----------------- |
| 100               | 50                | 49.9              |
| 400               | 200               | 199.2             |
| 1,600             | 800               | 783 to 785        |
| 6,400             | 3,200             | 3,002 to 3,013    |

![Pages a second for each number of pages in progress](../../../../experiments/web-crawler/charts/rate.svg)

The rate is the pages in progress divided by the wait. No site was asked twice
within its pause in 127,500 requests.

The process spent 0.27 to 0.41 ms of processor on a page, so 3,000 pages a
second took about one core. The crawler waits; it barely computes. Finding
the links in a real page took 0.52 ms on average, a fifth of a core at
386 pages a second.

The real web has enough sites for this. In a slice of Common Crawl's index the
middle site had 5 pages, and the top 1% of sites held 36% of the pages. Common
Crawl itself asked each larger site about once every 29 seconds and still
fetched 2,003 pages a second.

## Design: knowing what was seen

**What is missing:** pages link to each other. Without a memory of what it has seen,
the crawler queues the shop's home page again for every page that links to it.

```mermaid
flowchart LR
  F[Frontier, a queue per site] -->|next address| W[Fetchers]
  W -->|page| O[(Object storage)]
  W -->|links| S[Seen list]
  S -->|new links| F
  classDef new fill:#dbeafe,stroke:#2563eb
  class S new
```

Every link is checked against the addresses already seen, 34,000 times a
second. A set of the addresses themselves is exact and large. We put
7,357,038 real addresses from Common Crawl in a set in memory: 134 bytes each,
134 GB for a billion.

A Bloom filter does not keep the addresses. It is one long row of bits, all 0 at the
start, that every address shares. To add an address, 7 hashes of it pick 7 places in
the row, and those bits become 1. To ask about one, look at its 7 places. When any is
0, the address is certainly new. When all are 1, it is probably seen: other addresses
may have set those same bits.

The sizes follow from the mistakes you accept. For about 1 wrong answer in 100, the
row needs roughly 10 bits for each address, and 7 hashes make the best use of them.

| Kept as                              | Bytes for a billion | Wrongly seen |
| ------------------------------------ | ------------------- | ------------ |
| A set of the addresses               | 134 GB              | 0            |
| Postgres, one row each               | 64 GB               | 0            |
| A table of 64-bit fingerprints       | 17 GB               | 0            |
| A Bloom filter, 10 bits and 7 hashes | 1.25 GB             | 0.8%         |

![Bytes to remember a billion addresses](../../../../experiments/web-crawler/charts/memory.svg)

A billion addresses fit in 1.25 GB. The crawl finds more addresses than it
fetches, so size the filter by those: 10 billion need 12.5 GB. Past its planned
size its mistakes rise fast. The filter wrongly said seen for 0.82% of
real new addresses, as the formula predicts. It never says new for an address
it holds, so no page is fetched twice because of it.

The cost of the mistake is one page in 120 skipped. Start each crawl
with an empty filter and other hash functions, so a different 1 in 120 is
skipped.

> **Common mistake:** letting the database answer the checks alone. Postgres
> with 32 connections answered 95,000 a second in one sitting and 3,300 in the
> next on the same rented machine, while it sat almost idle waiting on the
> disk. Keep the filter in memory in front of it.

Both the queues and the seen list must outlive a crash. The queues are saved on disk,
and the seen list is copied there every few minutes. After a crash the crawler loads
both and fetches a few minutes of pages again.

## Deep dive: a site without end

A calendar site links each month to the next, for ever. Every month has a new
address, so the seen list does not help. Two limits end it, and neither needs
to recognise a calendar. A new site stops at 500 pages, and the limit rises with
the number of other sites that link to it. A link more than 16 steps from its
starting page is dropped. The cost: pages of a good, large site that few link
to are missed.

Our made-up web had one such calendar. In the four 30-second runs it gave 0,
0, 1 and 5 pages. Neither limit was reached on it. At 6,400 pages in progress,
76,505 links were dropped because their site was full, all from ordinary
sites, and none for depth.

The pause slows the trap first: one page at a time, a second apart, is about
one page every 3 seconds. The limit still matters. Over a month that pace gives
860,000 pages, and the limit of 500 stops it after about 25 minutes.

## Deep dive: fetching again

So far each page is fetched once. A news page changes every hour, and a manual from
2009 never does. Keep a record for each page with a hash of its content and the time
it is due again, and put it back in its site's queue at that time. Give each
page its own wait. When a fetch finds the same content, double the wait. When
it finds new content, halve it. Keep the wait between an hour and some months,
and give refetches a fixed share of the 386 a second. Ask with `If-Modified-Since` or the ETag of the
copy, so an unchanged page answers 304 with no body.

This bets that the past predicts the future. We took the pages that appear in
three monthly crawls of Common Crawl and compared the hash of their content.

| Pages       | In all three | Changed again, after a change | Changed, after staying the same |
| ----------- | ------------ | ----------------------------- | ------------------------------- |
| All         | 79,367       | 98%                           | 14%                             |
| Home pages  | 37,569       | 97%                           | 12%                             |
| Other pages | 41,798       | 98%                           | 22%                             |

![Pages that changed by the third crawl](../../../../experiments/web-crawler/charts/change.svg)

A page that changed is seven times as likely to change again, so the bet holds.

The hash covers the whole page, so a new date or a new advertisement counts as
a change. 90% of pages changed between two crawls by this hash. A crawler that
hashes only the main text sees far fewer changes and saves far more fetches.

## Deep dive: many machines

One machine held 3,000 pages a second on a made-up web. The real web adds DNS,
slow and failing sites and the space to store pages, so the crawler grows to
several machines. Hash each site's name to pick its machine. All pages of a
site then live on one machine, and its pause stays a local rule.

A page on one machine links to sites that others own. The machine batches
those links and sends them to their owners, which check them against their own
seen lists. 87% of links point to the same site, so most stay local.

## Other designs that work

- **A fixed set of queues instead of one for each site.** Mercator kept a few
  back queues for each fetching thread and gave each queue one host at a time.
  The frontier then has a fixed number of queues, whatever the number of
  sites, and keeps the same rule.
- **Prioritise by importance.** Fetch pages with many incoming links first, and
  keep the per-site queues for politeness.
- **Ask the site.** A sitemap lists a site's pages, often with the date each
  last changed. Read it before guessing.

## Say it in a minute

"A billion pages in 30 days is 386 a second. A page can take 2 seconds, so
about 772 are in progress at once. The frontier keeps a queue for each site,
one page at a time and a pause after it, and a heap of sites by when each may
be asked. Measured with one process, the rate followed the pages in progress,
3,000 a second at 6,400, with no impolite request. A page holds 88 links on
average, so the seen list is asked 34,000 times a second. A Bloom filter holds
a billion addresses in 1.25 GB and skips under 1% of new pages. A limit of 500
pages a site ends a trap. A page that changed comes back sooner: 98% of pages
that had changed changed again, against 14% of those that had not."

Now say it yourself in [the practice question](https://lab.rising.sh/problems/web-crawler/).

## Built and measured

We built the frontier, the seen list and the link finder, and tested them
against three monthly crawls of Common Crawl and a made-up web. The code, the
results and the guesses the numbers proved wrong are in the
[web crawler experiment](../../../../experiments/web-crawler/).
