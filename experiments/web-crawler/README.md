---
title: Web crawler
summary: A crawler for a billion pages a month, tested against three monthly crawls of Common Crawl and a made-up web. It measures pages in progress against pages a second, the pause for each site, the memory of the seen list, a trap site and how often pages change.
source: https://lab.rising.sh/practice/web-crawler/
started: 2026-12-16
question: web-crawler
status: done
lesson: "Keep about 800 pages in progress, one at a time for each site, and remember addresses in a Bloom filter. One process held 3,000 pages a second with no impolite request, the filter held a billion addresses in 1.25 GB, and a page that had changed changed again 98% of the time against 14% for one that had not."
---

## Brief

Our drill on a web crawler made claims about how many pages must be in
progress at once, how to stay polite to each site, how much memory the list of
seen addresses needs, how to escape a trap site and when to fetch a page again.
Nobody had tried them. This experiment builds the crawler and measures each
claim against three monthly crawls of Common Crawl and a made-up web.

## Design

- The frontier holds one queue for each site. A site has at most one page in
  progress, and its next page waits one second after the last one ended. A
  heap orders the waiting sites by the time each may be asked again.
- A site stops at 500 pages, and a link more than 16 steps from its starting
  page is dropped. Both limits end a trap site that makes pages without end.
- Every link found is checked against the addresses already seen. Only a new
  one enters the frontier. The seen list is a Bloom filter: 10 bits for each
  address and 7 hashes.
- The crawl loop keeps a fixed number of pages in progress and starts the next
  one as soon as one ends.

## Build

`src/` holds the crawler:

- `frontier.ts`: the queues of each site, the pause and the limits.
- `seen.ts`: the Bloom filter, and a table of 64-bit fingerprints to compare
  it with.
- `links.ts`: the links of a page, found with Bun's HTML rewriter. It follows
  the page's `<base>`.
- `crawl.ts`: the loop that keeps pages in progress.

`bench/` reads the data and runs the tests:

- `commoncrawl.ts`: reads a slice of a crawl's index, one request at a time
  with a pause, as Common Crawl asks.
- `warc.ts`: the stored pages of one crawl file.
- `web.ts`: the made-up web. Twenty thousand sites, where a few get most of
  the links, each page answers after two seconds, and one site is a calendar
  with a page for every month. It counts every request that reaches a site
  before the pause has passed.
- `crawler.ts`: one crawler process against the made-up web.
- `runs/`: one file for each test below.

`bun run measure` downloads the slice of the three crawls, runs every test,
and writes `results.json` and the charts. It needs Linux, Postgres 18 and a few
hours, most of them spent waiting between requests to Common Crawl. It ran on a
machine with 47 GB of memory, and the table of fingerprints alone takes 17 GB.
We did not measure the disk it needs. The Postgres table takes 6.4 GB and its
write-ahead log may grow to 32 GB, so plan on about 50 GB.

```sh
cd experiments/web-crawler
bun run measure
```

The [lesson](../../skills/system-design/references/lessons/web-crawler.md)
goes through the design step by step, with diagrams.

## The data

Common Crawl fetches about two billion pages a month and publishes an index of
every address. The index is sorted by the site's name written backwards, so a
range of it holds every page of a set of whole sites. We read the range from
`com,kristenelizabethdesign)` to `com,laliga)~` in three crawls:
`CC-MAIN-2026-39`, `-43` and `-47`. It is about a quarter of a percent of
each index.

The slice of `CC-MAIN-2026-47` holds 7,397,298 pages on 162,320 sites. Most
sites are small: the middle site has 5 pages, and 41,858 sites have one. A few
are large. The top 1% of sites hold 36% of the pages, and the largest,
`www.ksl.com`, has 20,425. A crawler's work comes in lumps of one site.

Common Crawl itself asked each site of 100 or more pages about once every
29 seconds, the middle gap between two of its requests to one site. One gap in
ten was under 27 seconds. Its whole crawl has 2.7 billion lines of index,
about 2.2 billion pages, fetched in 12.8 days: 2,003 pages a second.

The pages and their links come from one crawl file of `CC-MAIN-2026-47`: 65,371
records, of which 21,428 are HTML pages.

The made-up web stands in for what a crawler cannot do to real sites: fetch
hundreds of pages a second from them. Its two-second answer is our guess at a
slow site far away.

## Measurements

Every test ran twice on a rented 24-core machine (AMD EPYC 7B13, 47 GB) with
Bun. The data and the counts drawn from it were the same in both sittings. Speeds
differ, and the tables show both.

| Claim in our first text | Measured |
| --- | --- |
| Pages a second are the pages in progress divided by the wait. | **Yes.** 100 and 400 in progress gave over 99% of the expected rate, 1,600 gave 98% and 6,400 gave 94%. |
| A queue for each site with a pause keeps the crawler polite. | **Yes.** No site was asked twice within its pause, in 127,500 requests. |
| A Bloom filter of about 1.2 GB holds a billion addresses. | **Yes.** 1.25 GB, wrong for 0.8% of new addresses, as the formula says. |
| The database alone can answer whether an address is new. | **Partly.** Postgres answered 95,000 a second in one sitting and 3,300 in the other. The need is 34,000. |
| A limit on pages and on depth ends a trap. | **Partly.** The pause held the calendar to at most 5 pages in 30 seconds, so neither limit was reached on it. The page limit stops a site at 500 in the frontier's test. The depth limit never fired. |
| A page that changed before changes again. | **Yes.** 98% of the pages that had changed changed again, against 14% of those that had not. |
| The seen list is asked about 15,000 times a second. | **Wrong.** A page holds 88 links on average, so it is asked about 34,000 times. |

### Pages in progress

One crawler process on 8 cores against the made-up web, for 30 seconds at each
step. Every page there answers after 2 seconds.

| In progress | Expected a second | First sitting | Second sitting | Pages from the trap |
| --- | --- | --- | --- | --- |
| 100 | 50 | 49.9 | 49.9 | 0 |
| 400 | 200 | 199.2 | 199.1 | 0 |
| 1,600 | 800 | 783.2 | 785.2 | 1 |
| 6,400 | 3,200 | 3,012.7 | 3,001.9 | 5 |

![Pages a second for each number of pages in progress](charts/rate.svg)

The crawler spent 0.27 to 0.41 ms of processor on each page, so 3,000 pages a
second took less than one core. No request failed. A billion pages in 30 days
need 386 a second, so about 772 in progress.

Sites filled up fast. At 6,400 in progress, 76,505 links were dropped because
their site already had 500 pages, and none because it was too deep.

### The seen list

| Kept as | Bytes for a billion addresses | Add | Ask | Wrongly seen |
| --- | --- | --- | --- | --- |
| A set of the addresses | 134 GB | | | 0 |
| Postgres, one row each | 64 GB | | | 0 |
| A table of 64-bit fingerprints | 17 GB | 410 to 473 ns | | 0 |
| A Bloom filter, 10 bits and 7 hashes | 1.25 GB | 1,440 to 1,481 ns | 573 to 590 ns | 0.79% |

![Bytes to remember a billion addresses](charts/memory.svg)

The set was measured on 7,357,038 real addresses from the slice, with a mean
length of 72 characters. A Bloom filter of the same addresses wrongly said
seen for 0.82% of 6,975,907 addresses it had not been given. The Bloom filter
and the fingerprint table were then filled to a billion random keys. Postgres
held 100 million rows and the row size is scaled up.

Postgres had 8 cores, 32 connections and 40 links in each question.

| Sitting | Loading 100 million rows | Links a second | Postgres cores busy |
| --- | --- | --- | --- |
| First | 750 s | 94,982 | 1.54 |
| Second | 1,332 s | 3,272 | 0.1 |

In the second sitting Postgres sat almost idle. It was most likely waiting on
the rented machine's disk, which we did not measure.

### Pages and links

From one crawl file, 21,428 HTML pages.

| | Middle | One in ten above | Mean |
| --- | --- | --- | --- |
| Page size | 101 KB | 415 KB | 185 KB |
| Links on a page | 43 | 155 | 88 |
| Time to find the links | 0.30 to 0.33 ms | | 0.52 ms |

87% of the links point to the same site. At 386 pages a second, finding links
takes 0.2 of a core. Fetching them takes 71 MB a second, about 570 Mbit.

Few links repeat in a small crawl. Of the links found in the first 100 pages,
0.3% had been seen before; by the whole file of 21,428 pages, 6.6%.

### How pages change

The same pages in all three crawls, compared by Common Crawl's hash of their
content.

| Pages | In all three | Changed between the first two | Changed again | Changed later, after staying the same |
| --- | --- | --- | --- | --- |
| All | 79,367 | 90% | 98% | 14% |
| Home pages | 37,569 | 83% | 97% | 12% |
| Other pages | 41,798 | 96% | 98% | 22% |

![Pages that changed by the third crawl](charts/change.svg)

### What these numbers do not show

- The made-up web answers in exactly 2 seconds and never fails. Real sites
  answer slowly, fail and redirect.
- Each crawl ran for 30 seconds. A long crawl fills more sites to their limit
  and makes the frontier larger.
- Postgres gave two results 29 times apart on the same machine. A disk we
  control would give a fairer number.
- The hash covers the whole page. A page whose date or advertisement changes
  counts as changed, so 90% overstates real change.
- Only 79,367 pages were in all three crawls, about 1.1% of each. Common Crawl
  picks different pages each month, so this is not a sample of every page.
- The links come from one crawl file, and the sites from a quarter of a percent
  of the index.
