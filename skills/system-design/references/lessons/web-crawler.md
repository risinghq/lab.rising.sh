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
  of at least a second. It also obeys robots.txt, a file in which a site says what crawlers
  may fetch.
- **Does it run a page's scripts?** No. It reads the HTML.
- **Which pages come first?** The starting list, then pages by how many links
  point to them. We keep the order simple here.

## Functional requirements

- Fetch pages from a list of starting addresses and follow their links.
- Store each page for the search index.
- Fetch a page again when it has likely changed.

## Non-functional requirements

- A billion fetches in 30 days. Coming back to a page counts too, so there are fewer
  different pages than that.
- No site gets more than one request at a time, with a pause between them.
- An endless site does not trap the crawler.

The arithmetic:

- 30 days are 2.6 million seconds, so a billion pages are **386 pages a
  second**.
- A page takes up to 2 seconds. Pages in progress are the rate times the wait:
  386 × 2 = **about 772 at once**.
- Common Crawl is a free copy of a large part of the web. In a sample of it, the
  mean page is 185 KB. A billion pages are **185 TB a month**, about 40 TB compressed.

## Core entities

```mermaid
erDiagram
  SITE ||--o{ ADDRESS : "queue of"
  SITE ||--o{ PAGE : holds
  PAGE ||--o{ LINK : "links to"
  SITE {
    string host
    time next_allowed
  }
  ADDRESS {
    string url
  }
  PAGE {
    string url
    time fetched_at
    string stored_at
  }
```

- **Site**: a host with its own queue of addresses, and the time it may be asked next.
- **Address**: one link still to fetch.
- **Page**: what was fetched, when, and where the copy is stored.

## API

The crawler is internal. Two parts talk to each other: the frontier, which is the list of addresses
still to fetch, and the fetchers.

- `next()`: a fetcher asks the frontier for an address whose site may be asked now.
- `done(address, result)`: the fetcher reports a page.
- `add(addresses)` and `block(site)`: an operator adds starting pages or stops
  a site.

## Design: a queue for each site

Start with one queue of addresses. Hundreds of fetchers each take the next one, fetch
the page, store it and put its links at the end of the queue.

**What breaks:** the crawler finds the shop. Its 50,000 pages land in the queue one after
another, so hundreds of fetchers ask the same small server at once.

**Fix:** keep a queue for each site. A site has at most one page in progress, and its next page
waits a pause after the last one ended. The other sites keep the fetchers busy meanwhile. The
set of all these queues is called the frontier.

```mermaid
flowchart LR
  F[Frontier, a queue per site] -->|next address| W[Fetchers]
  W -->|page| O[(Object storage)]
  W -->|links| F
```

**Some pages are off limits.** A site lists them in a file called robots.txt. The crawler fetches it
before the first page, keeps it for a day, and drops the addresses it forbids.

## Design: which site is next?

**What breaks:** there are millions of queues. A fetcher that looks through all of them for a site whose
pause is over spends its time looking.

**Fix:** keep the sites sorted by the time each may be asked again, and take the first one. A heap does
this cheaply: it is a list that always has its smallest item on top.

We ran one crawler process against a made-up web of 20,000 sites, where every page takes 2
seconds. With 6,400 pages in progress it fetched 3,000 pages a second on about one core, and no
site was asked too soon. The crawler waits; it barely computes. So 386 a second is easy.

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

The seen list is asked often. The mean page holds 88 links, and 386 pages a second × 88 is
about 34,000 questions a second. We tried Postgres. It answered 95,000 a second in one hour and
3,300 in the next, when it had to wait for its disk. So the list belongs in memory.

**What breaks:** its size. Real addresses took 134 bytes each in a set in memory. A billion of
them need 134 GB, and the crawl finds many more addresses than it fetches.

## Design: a seen list that fits in memory

**Fix:** a Bloom filter. It does not keep the addresses. It keeps one long row of bits, all 0 at
the start, that every address shares. A hash turns an address into the number of one place in that row. Here is a
tiny one, with 3 hashes for each address:

```text
start                 0 0 0 0 0 0 0 0 0 0
add shop.com/a        picks places 1, 4, 7
                      0 1 0 0 1 0 0 1 0 0

ask shop.com/b        places 1, 5, 7: place 5 is 0      certainly new
ask shop.com/a        places 1, 4, 7: all are 1         probably seen
```

It says "probably", because other addresses may have set those same bits. It never says new for an
address that it holds, so no page is fetched twice because of it.

**Cost:** now and then a new page looks seen, and is skipped.

## Design: how large is the filter?

You choose how often it is wrong. More bits for each address mean fewer mistakes. With 10 bits and 7
hashes, it skips about 1 new page in 120. That is good enough for a search engine.

| Kept as               | A billion addresses | Ten billion |
| --------------------- | ------------------- | ----------- |
| A set of the addresses | 134 GB              | 1,340 GB    |
| A Bloom filter        | 1.25 GB             | 12.5 GB     |

Plan for ten billion, because the filter must hold every address the crawl finds. Past its planned
size, its mistakes rise fast.

> **A good place to stop the first time.** The crawler now fetches politely and remembers what it
> saw. Try the first three questions of the [drill](../quizzes/web-crawler.md). The deep dives below deal
> with a crash, traps, pages that change and more than one machine.

## Deep dive: the crawler crashes

- **What breaks:** the filter was in memory. An empty one says "new" for everything, and the crawl starts
  again from the first page.
- **Fix:** save the queues on disk, and copy the filter there every few minutes.
- **Cost:** after a crash, a few minutes of pages are fetched again.

## Deep dive: a site without end

A calendar site links each month to the next, for ever.

- **What breaks:** every month has a new address, so the seen list does not help. At one page
  every 3 seconds, the calendar gives 860,000 pages in a month, and none is worth having.
- **Fix:** two limits, and neither needs to recognise a calendar. A new site stops at 500 pages. Each
  other site that links to it raises the limit, so the well-known shop from the start can have all its
  50,000. And a link more than 16 steps from its starting page is dropped.
- **What we store:** a count of pages for each site, and a count of steps for each address.
- **Cost:** pages of a good, large site that few others link to are missed. We tested the fixed limit of
  500, and not how fast it should rise.

## Deep dive: fetching again

So far each page is fetched once.

- **What breaks:** a news page changes every hour, and a manual from 2009 never does. One wait
  for all is too long for the first and wasted on the second.
- **Fix:** give each page its own wait. Same content as last time: double the wait. New content:
  halve it. Keep it between an hour and a month.
- **What we store:** a row for each page, with its address, its wait, the time of the next fetch and a
  hash of its content. Hash the main text only, or a new date on the page counts as a change.
- **Cost:** refetches use up part of the 386 a second. Give them a fixed share, so that new pages
  still get their turn.

This bets that the past predicts the future. We compared 79,367 pages over three monthly crawls.
Of the pages that had changed, 98% changed again. Of those that had stayed the same, 14% did. So
the bet holds.

## Deep dive: a page that did not change

- **What breaks:** we load a whole page only to learn that it is the same.
- **Fix:** many sites send an ETag with a page, a short name for its current version. The crawler sends
  back the one it has. If nothing changed, the site answers 304 with no page. Others accept the
  date of our copy in the same way.
- **Cost:** some sites send neither, and then we load the page.

## Deep dive: many machines

Our test had a made-up web. The real one has slow sites, and each site's name must first be looked up, to find
its server. So the crawler grows to several machines.

- **What breaks:** two machines fetch from the same site at once. Each keeps the pause, and the site gets
  twice the requests.
- **Fix:** hash the site's name to pick a machine. All pages of a site then live on one, and its pause
  stays a local rule.
- **Cost:** a page links to sites that other machines own. Those links travel, so the machine collects them
  and sends them in groups. The owner checks them against its own seen list. 87% of links point to
  the same site, so most stay.

## Other designs that work

- **A fixed set of queues instead of one for each site.** Give each fetcher a few queues, and let
  each queue hold one site at a time. The number of queues then stays the same, however many sites
  there are.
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
ten billion addresses in 12.5 GB and skips under 1% of new pages. A limit of 500
pages a site ends a trap. A page that changed comes back sooner: 98% of pages
that had changed changed again, against 14% of those that had not."

Now close the page and say it yourself.

## Built and measured

We built the frontier, the seen list and the link finder, and tested them
against three monthly crawls of Common Crawl and a made-up web. The code, the
results and the guesses the numbers proved wrong are in the
[web crawler experiment](../../../../experiments/web-crawler/).
