---
title: Search suggestions
summary: Show five searches after every letter before the next key lands, store the lists before anyone types, and put this hour's news in them.
---

# Worked example: search suggestions

## The problem

A search box shows five suggestions under what a person has typed, and changes
them after every letter. The suggestions are the searches other people made
most often that begin with those letters. News should reach the box within
minutes.

- Scale: 30 million searches a day, five suggestions, a usual pause of 240 ms
  between two keys.
- Out of scope: the results page, spelling correction, suggestions that differ
  for each person.

Four questions change the design. Ask them, then state the answer you assume:

- **How fast is fast enough?** Before the next key. A usual typist pauses about
  240 ms between keys, and the network takes part of that.
- **What ranks a suggestion?** How often people searched for it. Counting is
  the whole data model.
- **How fresh must it be?** Yesterday's counts are fine for most searches. News
  must show within minutes.
- **Who can push a suggestion?** Anyone who searches. A program that searches
  100,000 times must not count as 100,000 people.

In the steps below, **Met** marks what our first answer got right, and
**Missed** marks what we had to change after we built the design and measured
it.

To measure it, we needed a real day of searches. Nobody publishes one, so we
used a day of English Wikipedia page views and treated each view of an article
as a search for its title. That gave 1.5 million searches seen at least 10
times, with 160 million views between them.

## Functional requirements

- Show the five most searched beginnings of what was typed, after each letter.
- Rank suggestions by how often people searched for them.
- Show a search that rises in the news within minutes.

## Non-functional requirements

- The answer arrives before the next key.
- The box keeps working at the busiest hour of the day.
- A suggestion that should not show can be removed at once.

Arithmetic: a box asks once per letter until the search shows. On our day, a
search showed after 7.3 letters on average. 30 million searches times 7.3 are
219 million requests a day, about 2,500 a second. At a busiest hour three times
the mean, that is about 7,600 a second.

> **Missed:** we had said people type 10 letters for each search. Searches
> were 18.2 letters long, and a search showed in the list after 7.3.

## Core entities

```mermaid
erDiagram
  SEARCH ||--o{ SUGGESTION_LIST : "ranks in"
  SEARCH {
    text q PK "lower case"
    bigint n "searches in the day"
  }
  SUGGESTION_LIST {
    text beginning PK "such as ca"
    text_array best "five searches in order"
  }
  HOUR_COUNT {
    text q PK
    bigint n "searches in the last hour"
  }
```

- **Search:** one row for each search text, with its count for the day. This
  is the truth the lists come from.
- **Suggestion list:** the five best searches for one beginning. It is derived,
  so it can always be built again.
- **Hour count:** the searches of the last hour, counted apart for the news.

## API

- `GET /suggestions?q=ca` returns five strings. The same beginning gives the
  same answer for minutes, so the browser and the server may both keep it.

## Design: sort the matches on each key

```mermaid
flowchart LR
  B[Search box] -->|"GET ?q=ca"| S[Server]
  S -->|"range of the index, sort by n"| T[(Searches table)]
```

The table keeps the searches in an index in byte order, so every search that
begins with "ca" lies in one range of it. For each key, the server reads that
range, sorts it by count and returns five.

A short beginning matches many searches:

| Beginning | Searches under it | Sorted live |
| --- | --- | --- |
| "s", the busiest letter | 128,747 | 31 ms |
| "li", the busiest two | 57,530 | 16 ms |
| "the", the busiest three | 47,010 | 13 ms |
| "ca" | 22,539 | 8 ms |

On eight cores, sorting live answered 993 requests a second with all eight
busy. The busiest hour needs about 7,600.

> **Missed:** we had said two million searches begin with "ca". On our day,
> 22,539 did. Sorting them still took 8 ms, and the busiest letter took 31.

## Design: lists made before anyone types

```mermaid
flowchart LR
  B[Search box] -->|"GET ?q=ca"| S[Server]
  S -->|one row| L[(Lists per beginning)]
  T[(Searches table)] -->|nightly build| L
  classDef new fill:#dbeafe,stroke:#2563eb
  class L new
```

Each night a job makes the five best for every beginning up to 20 letters and
stores them, one row per beginning. A key reads one row.

The build does not sort every range again. The five best under "ca" are among
the five best under each "ca?" one letter longer. So it builds the 20-letter
lists first, then each shorter level from the one below it.

| | Sorted live | Stored list |
| --- | --- | --- |
| "s" | 31 ms | 0.16 ms |
| "ca" | 8 ms | 0.12 ms |
| Answers a second, 32 connections | 993 on 8 cores | 48,938 on 2.9 cores |

Both ways gave the same five every time. Stored lists answered more than six
times the busiest hour, on three cores.

The build made 10.4 million lists in 98 s. They take 1.8 GB in Postgres, and
3.2 GB when one server loads them all into memory. Past 20 letters there is no
row, and the few searches left are sorted live in under a millisecond.

> **Met:** we had said a stored list answers in well under a millisecond.
> It took 0.12 to 0.17 ms.

> **Missed:** we had said all the lists would be hundreds of megabytes, small
> enough to send to the browser. They took 1.8 GB.

Short beginnings are asked most, so a cache in each server helps. Of the
beginnings a sample of searches asked, keeping the busiest 10,000 answered 68%,
and the busiest 100,000 answered 91%. See
[per-node caches](../concepts/per-node-caches.md).

## Deep dive: fewer requests from the box

The box asks after every letter. Some of those answers are never seen, because
the next key lands first.

- **What breaks:** nothing at our rate. The wasted requests grow with every
  user, and each one costs a server.
- **Fix:** wait until the typing pauses before asking. Keep past answers in the
  browser, so a deleted letter needs no request.
- **Cost:** every answer arrives later by the length of the wait.

We drew 200,000 searches from the day, as often as people made them, and typed
each one with pauses spread around a mean:

| Typist, mean pause | No wait | 100 ms | 200 ms | 300 ms |
| --- | --- | --- | --- | --- |
| Quick, 120 ms | 7.3 | 4.4 | 1.6 | 1.1 |
| Usual, 240 ms | 7.3 | 6.9 | 4.4 | 2.5 |
| Slow, 360 ms | 7.3 | 7.2 | 6.2 | 4.4 |

A wait shorter than the person's own pause saves little.

> **Missed:** we had said a wait of 100 ms cuts a quick typist to two or three
> requests. It cut them to 4.4. It took 200 ms to reach 1.6.

The first letters help least. Only 1.9% of searches showed by the second
letter, and 9.5% by the third. 40% showed by the fifth, and half by the sixth.

> **Missed:** we had said suggestions are worth most at the second and third
> letter. Few searches show that early.

## Deep dive: the news at 14:00

The lists are built at night. At 14:00 a name is in the news, and people start
typing it.

- **What breaks:** the nightly lists do not know it until tomorrow. Rebuilding
  all of them every minute repeats a 98 s job for a few searches.
- **Fix:** count the searches of the last hour apart, every minute. A search
  rises when its hour runs at three times its pace over the day, with at least
  100 searches. Weigh its hour as a day of such hours, and merge it with the
  nightly five.
- **Cost:** a second count to keep, and a merge on every answer.

At 14:00 of the next day, the hour held 1.6 million searches. Counting the
risers took 1.4 s, and 613 rose:

| Search | Last hour | The day before | Shown after, nightly | Shown after, mixed |
| --- | --- | --- | --- | --- |
| warren buffett | 74,474 | 4,701 | 3 letters | 1 letter |
| susan buffett | 10,282 | 556 | 7 letters | 1 letter |
| berkshire hathaway | 7,485 | 2,109 | 4 letters | 1 letter |
| charlie munger | 4,227 | 1,485 | 9 letters | 1 letter |

> **Met:** we had said the last hour is small enough to count every minute. It
> took 1.4 s, and the top risers showed after the first letter.

## Deep dive: a program pushes an insult

Someone has a program search for an insult with a name in it, 100,000 times.

- **What breaks:** the counts believe every search. The next night the insult
  is in the list for everyone who types the name.
- **Fix:** count each person or device once per search text per day. Keep a
  block list and check it on every answer, so a bad suggestion leaves within
  seconds.
- **Cost:** counting people needs an id for each search, and the block list
  needs someone to fill it.

We did not build this part. Our page views carry no person.

## Other designs that work

- **A trie in memory.** Keep the searches in a tree of letters, with the five
  best stored at each node. It is the same idea as the stored lists, held in
  one server's memory. Our 10.4 million lists took 3.2 GB there, and one core
  read 3.6 million a second.
- **Lists only for short beginnings.** Store lists up to 6 or 8 letters, where
  ranges are large, and sort live past them. The lists shrink, and long
  beginnings still answer in under a millisecond.
- **A search engine's own suggester.** Elasticsearch and others keep a
  prefix structure of their own. It saves the build and gives up control over
  ranking and freshness.

## Say it in a minute

"Each key asks for five searches that begin with what was typed. A search shows
after about seven letters, so 30 million searches are 2,500 requests a second,
7,600 at the busiest hour. Sorting the matches on every key took 8 to 31 ms and
answered under a thousand a second on eight cores. So each night I build the
five best for every beginning, from the longest beginnings down, and a key
reads one row: 0.12 ms, and 49,000 a second on three cores. The news comes from
the last hour, counted every minute in about a second. A search that runs at
three times its daily pace is mixed in, and it shows after one letter. A block
list checked on every answer takes down what should not show."

Now say it yourself in [the practice question](https://lab.rising.sh/practice/autocomplete/).

## How this lesson was made

We wrote the interview question first. Then we built the suggestions on
Postgres with a day of Wikipedia page views, measured each claim twice, and
corrected the ones that were wrong. The code and the results are in the
[autocomplete experiment](../../../../experiments/autocomplete/).
