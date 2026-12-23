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

To measure it, we needed a real day of searches. Nobody publishes one, so we
used a day of English Wikipedia page views and treated each view of an article
as a search for its title. It is test data only: it is larger than our 30 million searches
a day, so what passes here passes there.

## Functional requirements

- After each letter, show the five most frequent searches that begin with what was
  typed.
- Rank suggestions by how often people searched for them.
- Show a search that rises in the news within minutes.

## Non-functional requirements

- The answer arrives before the next key.
- The box keeps working at the busiest hour of the day.
- A suggestion that should not show can be removed within seconds.

Arithmetic: a box asks once per letter until the search shows. On our day, a
search showed after 7.3 letters on average. 30 million searches times 7.3 are
219 million requests a day, about 2,500 a second. At a busiest hour three times
the mean, that is about 7,600 a second.

> **Common mistake:** multiplying by the length of a search. Searches were 18.2
> letters long, but the box stops asking once the search shows in the list.
> Count the letters typed until then.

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
- **Hour count:** the searches of the last hour. Yesterday's counts do not know today's
  news, and this one does.

## API

- `GET /suggestions?q=ca` returns five strings. The same beginning gives the
  same answer for minutes, so the server may keep it. The browser keeps it for
  some seconds only, because a removed suggestion must go.

## Design: sort the matches on each key

```mermaid
flowchart LR
  B[Search box] -->|"GET ?q=ca"| S[Server]
  S -->|"range of the index, sort by n"| T[(Searches table)]
```

The table keeps the searches in an index in alphabetical order, so every search that
begins with "ca" lies in one range of it. For each key, the server reads that
range, sorts it by count and returns five.

A short beginning matches many searches:

| Beginning                | Searches under it | Sorted live |
| ------------------------ | ----------------- | ----------- |
| "s", the busiest letter  | 128,747           | 31 ms       |
| "li", the busiest two    | 57,530            | 16 ms       |
| "the", the busiest three | 47,010            | 13 ms       |
| "ca"                     | 22,539            | 8 ms        |

On eight cores, sorting live answered 993 requests a second with all eight
busy. The busiest hour needs about 7,600.

## Design: lists made before anyone types

```mermaid
flowchart LR
  B[Search box] -->|"GET ?q=ca"| S[Server]
  S -->|one row| L[(Lists per beginning)]
  T[(Searches table)] -->|nightly build| L
  classDef new fill:#dbeafe,stroke:#2563eb
  class L new
```

Each night a job makes the five best for every beginning and stores them, one row per
beginning. A key then reads one row.

|                  | Sorted live    | Stored list         |
| ---------------- | -------------- | ------------------- |
| "s"              | 31 ms          | 0.16 ms             |
| Answers a second | 993 on 8 cores | 48,938 on 2.9 cores |

Both ways gave the same five every time. Stored lists answered more than six
times the busiest hour, on three cores.

## Design: build the lists quickly

Sorting every range again would repeat the same work for each beginning. The longer lists already
hold what a shorter one needs. A small example that keeps only the best two:

```text
"cat"  cat food 90, cat names 70
"car"  car rental 80, car wash 40
"ca"   cat food 90, car rental 80
```

The best of "ca" are always among the best of "caa", "cab" and so on, plus the search "ca" itself. So
the job builds the longest beginnings first, then each shorter level from the one below it.

## Design: what the lists cost

**Where to stop.** A beginning of 30 letters matches only a few searches, so sorting them
live takes under a millisecond. We store lists for up to 20 letters and sort live past
that.

**How large they are.** The build made 10.4 million lists in 98 s. They take 1.8 GB in
Postgres. That is far too much to send to a browser, so the lists stay on the server.

## Design: keep the busiest lists in memory

People ask for short beginnings most. A cache of the 10,000 busiest beginnings in each server
answered 68% of the requests in our test, without asking Postgres. See
[a copy in every server](../concepts/per-node-caches.md).

> **A good place to stop the first time.** The box now answers before the next key. Try the first
> questions of the [drill](../quizzes/autocomplete.md). The deep dives below bring in the news, keep
> bad suggestions out and save requests.

> **A good place to stop the first time.** The box now answers before the next key. The deep
> dives below bring in the news, keep bad suggestions out and save requests.

## Deep dive: the news at 14:00

The lists are built at night. At 14:00 a name is in the news, and people start
typing it.

- **What breaks:** the nightly lists do not know it until tomorrow. Rebuilding
  all of them every minute repeats a 98 s job for a few searches.
- **Fix:** every minute, count the searches of the last hour on their own. Find the ones
  that rise, and mix them into the nightly five.
- **Cost:** a second count to keep, and a merge on every answer.

## Deep dive: when does a search rise?

Compare its hour with its usual pace. On our day, "warren
buffett" had 4,701 searches the day before and 74,474 in one hour. An hour like that all
day long would be 74,474 × 24, about 1.8 million. That is some 380 times its usual day, so it
rises. We ask for at least three times the usual pace, and at least 100 searches, so that
two people do not make news.

## Deep dive: where does the news go in the list?

Use the same 1.8 million as its count, and sort it with the
nightly five.

| Search             | Shown after, nightly | Shown after, mixed |
| ------------------ | -------------------- | ------------------ |
| warren buffett     | 3 letters            | 1 letter           |
| berkshire hathaway | 4 letters            | 1 letter           |
| charlie munger     | 9 letters            | 1 letter           |

Finding the 613 searches that rose took 1.4 s, so doing it every minute is easy.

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

## Deep dive: fewer requests from the box

The box asks after every letter. Some of those answers are never seen, because
the next key lands first. At our rate the servers carry that. With ten times the people,
you may want to stop paying for it.

- **Fix:** keep the last answers in the browser, so a deleted letter needs no
  request. If that is not enough, ask only when the typing pauses for a moment.
- **Cost:** every answer arrives later by the length of the wait.

A short wait saves little, because it must be close to the person's own pause. For a usual
typist, who pauses 240 ms between keys, a wait of 100 ms saved 5% of the requests, and 200 ms
saved 40%. At our rate we send on every key.

## Other designs that work

- **A trie in memory.** A trie is a tree of letters: from "c" you go to "ca", then to "cat".
  Keep the five best at each point. It is the same idea as the stored lists, held in one
  server's memory. Our lists took 3.2 GB there.
- **Lists only for short beginnings.** Store lists up to 6 or 8 letters, where
  ranges are large, and sort live past them. The lists shrink, and long
  beginnings still answer in under a millisecond.
- **A search engine's own suggestions.** Elasticsearch and others have this built in. It saves
  the build, and you give up control over ranking and freshness.

## Say it in a minute

"Each key asks for five searches that begin with what was typed. A search shows
after about seven letters, so 30 million searches are 2,500 requests a second,
7,600 at the busiest hour. Sorting the matches on every key took 8 to 31 ms and
answered under a thousand a second on eight cores. So each night I build the
five best for every beginning, from the longest beginnings down, and a key
reads one row: under 0.2 ms, and 49,000 a second on three cores. The news comes from
the last hour, counted every minute, which takes 1.4 seconds. A search that runs at
three times its daily pace is mixed in, and it shows after one letter. A block
list checked on every answer takes down what should not show."

Now close the page and say it yourself.

## Built and measured

We built the suggestions on Postgres with a day of Wikipedia page views and
measured each step twice. The code, the results and the guesses the numbers
proved wrong are in the
[autocomplete experiment](../../../../experiments/autocomplete/).
