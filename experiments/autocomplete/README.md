---
title: Search suggestions
summary: A day of English Wikipedia views as searches, with five suggestions for each beginning sorted live or made the night before, the requests a typist sends, and the searches that rise in the last hour.
source: https://lab.rising.sh/practice/autocomplete/
started: 2026-12-16
question: autocomplete
status: done
lesson: "Make the five best for every beginning once a night and read one row per key. Sorting the matches live took 8 to 33 ms and answered 49 times fewer requests. Count the last hour apart, and the news shows after one letter."
---

## Brief

Our drill on search suggestions made claims about how many searches share a
beginning, what sorting them costs, how much a wait between keys saves, and how
fast the news can reach the box. Nobody had tried them. This experiment builds
the suggestions on a real day of searches and measures each claim.

## Design

- A day of searches is counted into one table: the text and how often it was
  looked for. A search seen fewer than 10 times is left out.
- Each night, a build makes the five most looked-for searches for every
  beginning up to 20 letters, and stores them as one row per beginning.
- A key asks for the row of the letters typed so far. A beginning longer than
  20 letters has no row, and the few searches under it are sorted live.
- The searches of the last hour are counted apart. Those that run at three
  times their pace over the day are mixed into the answer.

## Build

`src/` holds the suggestions:

- `search-text.ts`: an article title turned into the text a person would type.
- `build.ts`: the nightly lists, from the longest beginnings to the shortest.
  The best five under "ca" are among the best five under each "ca?" and the
  search "ca" itself, so each level reads the level below it and the searches of
  its own length.
- `suggest.ts`: a stored list, a list sorted live, and the mix with the risers.
- `risers.ts`: the searches of one hour that beat their day's pace.
- `typing.ts`: the requests a box sends when it waits for a pause between keys.
- `schema.sql`: the tables.

`bench/` loads the data and runs the tests:

- `views.ts`: downloads one hour of page views and keeps English articles.
- `lab.ts`: one Postgres on eight hardware threads, and the clients on the
  others. It fills the tables and builds the lists.
- `sample.ts`: 200,000 searches drawn as often as people made them.
- `runs/`: one file for each test below.

`bun run measure` starts Postgres, downloads the files, runs every test, and
writes `results.json` and the charts. It needs Linux and Postgres 18. The 25
hourly files are kept, so a second run does not download them again.

```sh
cd experiments/autocomplete
bun run measure
```

The [lesson](../../skills/system-design/references/lessons/autocomplete.md)
goes through the design step by step, with diagrams.

## The data

Nobody publishes a day of searches. Wikipedia publishes how often each article
was opened in each hour, and an article is mostly reached by typing its title.
We read the 24 hourly files of
[English page views](https://dumps.wikimedia.org/other/pageviews/) for
2026-12-01 and treated each view of an article as a search for its title.
"Star_Wars" becomes "star wars".

| Part | Count |
| --- | --- |
| Views in the day | 173,482,791 |
| Distinct searches | 6,922,092 |
| Searches seen at least 10 times | 1,541,315 |
| Their share of the views | 92% |
| Size of their table and its index | 93 MB and 80 MB |

The hour 14:00 of the next day plays "now" for the risers.

## Measurements

Every test ran twice on a 24-core server (AMD EPYC 7B13) with Postgres 18.7.
The tables show the first time. The second gave the same counts, lists, typing
and risers. Its times were within 7%, except two live sorts that ran about 30%
faster: "list o" took 13.6 ms and 25 letters took 0.49 ms.

| Claim in our first text | Measured |
| --- | --- |
| People type 10 letters for each search. | **Partly.** A search is 18.2 letters long. It shows in the list after 7.3 letters on average, and a box that stops asking then sends 7.3 requests. |
| Two million past searches begin with "ca". | **Wrong.** 22,539 do. The busiest letter, "s", has 128,747. |
| Sorting the matches for one letter is slow, and a stored list takes well under a millisecond. | **Yes.** Sorting took 8 to 33 ms for short beginnings, and a stored list 0.12 to 0.17 ms. |
| Suggestions are worth most at the second and third letter. | **Wrong.** Only 1.9% of searches showed by the second letter and 9.5% by the third. Half showed by the sixth. |
| At the fifth letter, many people are done. | **Yes.** 40% had their search in the list by the fifth letter. |
| Waiting for a pause of a tenth of a second cuts a quick typist's requests to two or three. | **Partly.** A quick typist went from 7.3 to 4.4. It took a wait of 200 ms to reach 1.6. |
| All the lists sent to the browser would be hundreds of megabytes. | **Wrong, it is more.** 10.4 million lists take 1.8 GB in Postgres and 3.2 GB in a server's memory. |
| The last hour is small enough to count every minute. | **Yes.** 1.6 million searches, counted in 1.3 to 1.4 s. |
| Mixing in the risers shows the news sooner. | **Yes.** 9 of the 10 fastest risers showed after the first letter, where the nightly list needed 3 to 9. |

### Sorting live against a stored list

Postgres keeps the searches in an index in "C" order, so every search that
starts with "ca" lies in one range of it. Sorting live reads that range and
sorts it by count. A stored list is one row, found by its key.

| Beginning | Searches under it | Sorted live | Stored list |
| --- | --- | --- | --- |
| "s", the busiest letter | 128,747 | 31.3 ms | 0.163 ms |
| "li", the busiest two | 57,530 | 16.2 ms | 0.130 ms |
| "the", the busiest three | 47,010 | 13.3 ms | 0.119 ms |
| "ca" | 22,539 | 8.2 ms | 0.124 ms |
| The busiest of 25 letters | 1,084 | 0.68 ms | 0.69 ms, sorted live |

![The time to list five suggestions, sorted live and stored](charts/lookup.svg)

Both ways gave the same five every time. Past 20 letters there is no stored
list, and sorting the few searches left takes under a millisecond.

The build made 10,406,447 lists, one for each beginning, in 98 s. They take
1.8 GB with their index.

### Answers a second

The clients asked the beginnings a box would ask, one after each key, over and
over for 10 s on 32 connections. The question has 30 million searches a day,
and a search asks 7.3 times on average (see below). That is 2,500 requests a
second over the day, and about 7,600 at a busiest hour three times the mean.

| Way | Answers a second | Postgres cores used |
| --- | --- | --- |
| Stored lists | 48,938 | 2.9 of 8 |
| Sorted live | 993 | 8 of 8 |
| Every list in one server's memory | 3.6 million on one core | |

![Answers a second from stored lists and from sorting live](charts/capacity.svg)

Sorting live used every core and answered an eighth of the busiest hour.
Stored lists answered more than six times that hour on three cores. Loading
all the lists into one map took 8.6 s and 3.2 GB.

### How much people type

200,000 searches were drawn as often as people made them. For each, we found
the first letter at which it entered the five shown for what was typed.

| Letters typed | Searches already shown |
| --- | --- |
| 1 | 0.2% |
| 2 | 1.9% |
| 3 | 9.5% |
| 4 | 25% |
| 5 | 40% |
| 6 | 53% |
| 8 | 76% |
| 10 | 88% |

A search is 18.2 letters long on average, and it shows after 7.3. Searches of
more than 20 letters were 31% of the draws.

### Waiting for a pause

The box asks after a key only when no other key follows within the wait. The
pauses between keys follow a log-normal spread around a mean. A large online
typing study measured a mean pause of 239 ms
([Dhakal and others, 2018](https://doi.org/10.1145/3173574.3174220)), so the
usual typist has a mean of 240 ms.

| Typist, mean pause | No wait | 100 ms | 200 ms | 300 ms |
| --- | --- | --- | --- | --- |
| Quick, 120 ms | 7.3 | 4.4 | 1.6 | 1.1 |
| Usual, 240 ms | 7.3 | 6.9 | 4.4 | 2.5 |
| Slow, 360 ms | 7.3 | 7.2 | 6.2 | 4.4 |

![Requests for one search at each wait](charts/requests.svg)

A wait shorter than the usual pause saves little. Each wait also delays every
answer by its own length.

### A cache in each server

Of the 1,453,977 beginnings the sample asked, 235,974 were different. A server
that keeps the busiest of them in memory answers this share itself:

| Beginnings kept | Asks answered |
| --- | --- |
| 1,000 | 45% |
| 10,000 | 68% |
| 100,000 | 91% |

### The last hour

At 14:00 of the next day, 1,623,863 searches had 7,351,932 views. A search
rises when its hour runs at three times its pace over the day, with at least
100 views. 613 rose, and counting them took 1.4 s.

| Search | Views in the hour | Views the day before | Shown after, nightly | Shown after, mixed |
| --- | --- | --- | --- | --- |
| warren buffett | 74,474 | 4,701 | 3 letters | 1 letter |
| susan buffett | 10,282 | 556 | 7 | 1 |
| howard graham buffett | 7,784 | 573 | 8 | 1 |
| berkshire hathaway | 7,485 | 2,109 | 4 | 1 |
| thinking in systems: a primer | 4,588 | 94 | 6 | 1 |
| charlie munger | 4,227 | 1,485 | 9 | 1 |
| howard buffett | 3,279 | 299 | 8 | 2 |

The mix weighs an hour's count as a day of such hours, so a search busy now
goes above one that was busy all day.

### What these numbers do not show

- Page views stand in for searches. A search box also sees typos, questions and
  searches that open no article.
- The clients and Postgres share one machine. Over a network, each answer gains
  a round trip.
- Nothing here blocks a bad suggestion. A block list checked on each answer is
  the plan, and it was not built.
