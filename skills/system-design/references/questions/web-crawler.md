---
title: Web crawler
level: intermediate
summary: Fetch a billion pages a month for a search engine, without harming a single small website and without fetching a page twice for nothing.
brief: >-
  Design the crawler of a search engine. It starts from a list of known
  addresses, fetches each page, stores it, finds its links and fetches those
  in turn. It must fetch a billion pages a month. Most sites are small, and a
  site that gets many requests at once can go down. Some sites make pages
  without end, and pages change at very different speeds. Design how pages
  are picked and fetched, how the crawler stays polite, how it knows which
  addresses it has already seen, and when it fetches a page again.
scale:
  - figure: 1 billion
    label: pages a month
  - figure: 185 KB
    label: a page on average
  - figure: 2 seconds
    label: for a slow site to answer
  - figure: 1 request
    label: at a time for each site
functional:
  - Fetch pages from a list of starting addresses and follow their links.
  - Store each page for the search index.
  - Fetch a page again when it has likely changed.
nonFunctional:
  - A billion pages in 30 days.
  - No site gets more than one request at a time, with a pause between them.
  - An endless site does not trap the crawler.
outOfScope:
  - Building the search index and ranking.
  - Running the scripts of a page.
  - Pages behind a login.
concepts:
  - queues-and-retries
  - capacity-arithmetic
  - sharding
lesson: web-crawler
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the crawler must do, in two to four short sentences. Cover what
      happens to one address from start to end, and who uses what was fetched.
    points:
      - id: fetch-follow
        required: true
        text: Fetches pages and follows their links.
        ask: What does the crawler do with one address?
        answer: It fetches the page, stores it, finds the links on it and adds the new ones to the addresses still to fetch.
      - id: store-pages
        required: true
        text: Stores the pages for the index.
        ask: Who reads what the crawler fetched?
        answer: The search index, later and on its own. The crawler writes each page to object storage and moves on.
      - id: refetch
        required: false
        text: Fetches pages again.
        answer: A page fetched once goes stale. The crawler comes back to it, sooner for a page that changes often.
  - kind: non-functional
    minutes: 4
    prompt: >-
      Work out the pages a second for a billion a month. With 2 seconds for each
      page, work out how many are in progress at once. Then work out the storage
      and the bandwidth.
    points:
      - id: rate
        required: true
        text: Works out the pages a second.
        ask: How many pages a second is a billion a month?
        answer: A month is 2.6 million seconds, so about 386 pages a second.
        concept: capacity-arithmetic
      - id: in-flight
        required: true
        text: Works out the pages in progress.
        ask: A page takes 2 seconds to answer. How many must be in progress at once?
        answer: 386 a second times 2 seconds is about 772. A crawler mostly waits, so one machine can hold that many open requests. Measured against a made-up web where every page took 2 seconds, 1,600 in progress gave 785 pages a second.
        concept: capacity-arithmetic
      - id: storage
        required: true
        text: Works out the storage and the bandwidth.
        ask: How much is a billion pages, and how fast does it arrive?
        answer: At 185 KB a page it is 185 TB a month, about 40 TB compressed. That arrives at 71 MB a second, or 570 Mbit.
        concept: capacity-arithmetic
  - kind: entities
    minutes: 3
    prompt: >-
      Name each thing the crawler must remember. Cover how the addresses still
      to fetch are kept, how you know an address was already added, and what you
      keep about a page you fetched.
    points:
      - id: site-queue
        required: true
        text: A queue for each site.
        ask: How do you keep the addresses still to fetch?
        answer: In one queue for each site, with the time that site may be asked next. A heap orders the sites by that time.
        concept: queues-and-retries
      - id: seen-set
        required: true
        text: A list of addresses already seen.
        ask: How do you avoid adding an address twice?
        answer: Every link is checked against the addresses seen so far, and only a new one enters a queue.
      - id: page-record
        required: true
        text: A page record with its history.
        ask: What do you keep for each page you fetched?
        answer: The address, when it was fetched, a hash of its content, where the stored copy is, and how often the hash changed.
  - kind: api
    minutes: 2
    prompt: >-
      The crawler has no users who call it, so give the calls between its own
      parts. For each, say what goes in and what comes back.
    points:
      - id: calls
        required: true
        text: Calls between the parts.
        ask: The crawler is internal. What do its parts ask each other?
        answer: "The fetchers ask the frontier for the next address whose site may be asked, and report each result with the links found. The frontier asks the seen list whether each link is new. An operator can add starting addresses and block a site."
        concept: resource-apis
  - kind: design
    title: Fetching politely
    minutes: 6
    scenario: >-
      The queue of addresses happens to hold 50,000 pages of one small shop in
      a row, and the crawler must still fetch 386 pages a second.
    prompt: >-
      Say what stops the crawler from sending the shop many requests at once,
      and how long the shop's 50,000 pages may take. Then say how you still
      reach 386 pages a second.
    points:
      - id: per-site
        required: true
        text: One request at a time for each site, with a pause.
        ask: What stops the crawler from sending the shop hundreds of requests at once?
        answer: Each site has its own queue and at most one page in progress. Its next page waits a pause after the last one ended, longer if robots.txt asks for it. A page takes up to 2 seconds and the pause is 1 second, so 50,000 pages take up to 42 hours. Measured in 127,500 requests, no site was asked twice within its pause.
      - id: many-sites
        required: true
        text: Many sites keep the crawler busy.
        ask: With one page at a time for each site, how does it reach 386 a second?
        answer: It works on many sites at once. 772 pages in progress need at least 772 sites ready. Most sites are small, with a middle of 5 pages, so there are plenty.
      - id: rate-measured
        required: false
        text: Knows the rate follows the pages in progress.
        answer: Measured with one process, 100, 400, 1,600 and 6,400 pages in progress gave 50, 199, 785 and 3,000 pages a second. The process used less than one core at 3,000.
      - id: robots
        required: false
        text: Reads robots.txt.
        answer: The crawler fetches each site's robots.txt first, keeps it for a day, and skips the paths it forbids.
  - kind: design
    title: Knowing what was seen
    minutes: 5
    scenario: >-
      A page holds about 90 links. The crawler must check each one against a
      billion addresses it has seen.
    prompt: >-
      Work out how many times a second the crawler asks if it has seen an
      address. Then say what holds a billion addresses so that one machine can
      answer, and what mistakes it may make.
    points:
      - id: check-rate
        required: true
        text: Works out the checks a second.
        ask: How often is the seen list asked?
        answer: 386 pages a second times 88 links is about 34,000 checks a second.
        concept: capacity-arithmetic
      - id: bloom
        required: true
        text: A Bloom filter in memory.
        ask: What holds a billion addresses on one machine?
        answer: A Bloom filter with 10 bits for each address and 7 hashes, 1.25 GB. It wrongly said "seen" for 0.8% of new addresses and never wrongly said "new". A set of the addresses themselves took 134 bytes each, 134 GB for a billion.
      - id: database-alone
        required: false
        text: Knows the database alone is uneven.
        answer: Postgres with one row for each address answered 95,000 checks a second in one test and 3,300 in the next on the same rented machine, waiting on its disk. A filter in memory answers first, and the database keeps the record.
  - kind: deep-dive
    title: A site without end
    minutes: 4
    prompt: >-
      One site has a calendar with a link to the next month, for ever. The
      crawler is in the year 4812.
    points:
      - id: limits
        required: true
        text: A limit on pages for each site and on depth.
        ask: What stops it?
        answer: Each site stops at a set number of pages, and a link too many steps from the start is dropped. The pause slows it first. Measured, the calendar gave at most 5 pages in 30 seconds, and the limit of 500 caps it for good.
      - id: seen-fails
        required: true
        text: Knows the seen list does not help.
        ask: Why does the seen list not stop it?
        answer: Each month has a new address, so every one is new.
  - kind: deep-dive
    title: Fetching again
    minutes: 5
    prompt: >-
      A news page changes every hour, and a manual from 2009 never changes.
      Both were fetched yesterday.
    points:
      - id: past-change
        required: true
        text: Uses how often the page changed.
        ask: When does each come back?
        answer: Each page gets its own wait. When the page was the same, the wait doubles, and when it changed, the wait halves. Measured on 79,367 pages in three monthly crawls, 98% of pages that had changed changed again, and 14% of those that had stayed the same.
      - id: conditional
        required: true
        text: Asks with the date of its copy.
        ask: How does an unchanged page cost almost nothing?
        answer: The crawler sends If-Modified-Since or the ETag of its copy. An unchanged page answers 304 with no body.
      - id: hash-noise
        required: false
        text: Knows a whole-page hash overcounts.
        answer: A date or an advertisement changes the hash. 90% of pages changed between two crawls by the hash. Hash the main text instead.
  - kind: deep-dive
    title: Many machines
    minutes: 4
    prompt: >-
      The crawler outgrows one machine. Ten machines now share the work.
    points:
      - id: split-by-site
        required: true
        text: Splits by site.
        ask: How do you split the queues so a site still gets one request at a time?
        answer: Hash the site's name to pick a machine. All pages of one site live on one machine, so its pause stays a local rule.
        concept: sharding
      - id: send-links
        required: true
        text: Sends links to their owner.
        ask: A page on machine 3 links to a site that machine 7 owns. What happens?
        answer: Machine 3 batches such links and sends them to machine 7, which checks them against its own seen list. 87% of links point to the same site, so most stay local.
---

The **frontier** holds one queue for each site and hands out the next address
whose site may be asked. **Fetchers** keep hundreds of pages in progress, store
each page and send its links through the **seen list**. A page's record holds
the hash of its content, which sets when it comes back.

```mermaid
flowchart LR
  F[Frontier, a queue per site] -->|next address| W[Fetchers]
  W -->|page| O[(Object storage)]
  W -->|links| S[Seen list]
  S -->|new links| F
  W -->|hash, time| P[(Page records)]
  P -->|due again| F
```

## Politeness

One page at a time for each site, and a pause after it. The site's robots.txt says
which pages are off limits. The crawler reaches its
rate by working on many sites at once.

## The seen list

A Bloom filter of 10 bits an address wrongly says "seen" for under 1% of new ones. A
crawl finds many more addresses than it fetches, so it is made for ten billion:
12.5 GB.

## Traps

A limit on pages for each site and on depth ends any site that makes pages
without end.

## Trade-offs

- A Bloom filter skips a few new pages to save a hundred times the memory.
- A longer pause is kinder to sites and needs more sites in progress.
- Fetching by past change finds news fast and visits a page that never changes
  rarely.
