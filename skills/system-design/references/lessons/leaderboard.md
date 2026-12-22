---
title: Game leaderboard
summary: Show 25 million players their place a second after each match, keep equal scores in a fixed order, and get the board back when its server loses it.
---

# Worked example: game leaderboard

## The problem

An online game ranks every player of a season. After each match, the ten
players in it see their new place among everyone, and the home screen shows the
top ten. A season lasts 90 days.

- Scale: 25 million players, 2,000 matches a second at the busiest hour, ten
  players in each match.
- Out of scope: boards for friends or for one country, matching players for a
  game, rewards at the end of the season.

Four questions change the design. Ask them, then state the answer you assume:

- **How fresh must a place be?** A second after the match. A board computed
  every few minutes does not do.
- **Who sends the points?** The game's server, which saw the match. A phone can
  claim any number.
- **How do equal points rank?** The player who got there first is above, and
  two players never swap.
- **What may a crash lose?** No points. The order can be made again from them.

## Functional requirements

- Record the new points of each player after a match.
- Show a player their place among everyone.
- Show the top ten.
- Start a new season with an empty board. The old one stays readable.

## Non-functional requirements

- A player sees their new place within a second of the match.
- Equal points always rank in the same order, the earlier one above.
- A lost server does not lose a season of points.

Arithmetic: 2,000 matches of ten players are 20,000 new scores a second and
20,000 questions for a place. If one player in ten also asks for the top ten,
that is 42,000 requests a second. 25 million players at a few dozen bytes each
are under 1 GB, so the whole board fits in the memory of one machine.

## Core entities

```mermaid
erDiagram
  SEASON ||--o{ PLAYER_SCORE : ranks
  PLAYER_SCORE {
    bigint player PK
    int points
    int seconds_left "when the points were reached"
    double score "points and seconds_left in one number"
  }
  SEASON {
    int id PK
    timestamp ends
  }
```

- **Player score:** one row for each player in the season. This table is the
  truth.
- **Season:** each one has its own set. At the change new scores go to the new set,
  and the old one stays until its results are saved.
- **Score:** one number that sorts the way the board does. It is derived from
  the points and the time, so it can always be made again.

## API

- `POST /matches/{id}/scores` records the points of a match. Only the game's
  servers may call it.
- `GET /players/{id}/place` returns the player's points and place.
- `GET /top?count=10` returns the top of the board.

## Design: count in the database

```mermaid
flowchart LR
  G[Game server] --> T[(Players table, index on score)]
  P[Player] --> A[Board API]
  A -->|"count(*) where score > mine"| T
```

A player's place is one more than the number of players with a higher score.
With an index on the score, the database can find a player quickly. The count
is the problem: the index keeps the scores in order, but no entry knows how
many lie above it. Postgres reads them one by one.

We filled Postgres 18 with 25 million players and counted the players above
five of them:

| Place   | Time     | Entries read |
| ------- | -------- | ------------ |
| 10th    | 0.13 ms  | 9            |
| 1,000th | 0.30 ms  | 999          |
| Top 1%  | 33 ms    | 249,999      |
| Middle  | 1,580 ms | 12,499,999   |
| Last    | 948 ms   | 24,999,999   |

For the last player, Postgres read the table from end to end instead of the
index, which was faster than the middle. Eight connections asking for the
middle player at once got about two answers a second. The question needs 20,000.

Another way is to rank everyone now and then and store the places. Postgres
took 43 to 49 s to rank 25 million rows, and the same sort in memory took
0.72 s. A place from Postgres is then a minute old, which the first requirement
rules out.

## Design: a sorted set

```mermaid
flowchart LR
  G[Game server] -->|1. scores| T[(Players table)]
  G -->|"2. ZADD"| R[(Redis sorted set)]
  P[Player] --> A[Board API]
  A -->|"ZREVRANK, ZREVRANGE 0 9"| R
  classDef new fill:#dbeafe,stroke:#2563eb
  class R new
```

A Redis sorted set keeps its members in order in a skip list. Each link of the
list records how many members it skips, so a place is the sum of the skips on
the way down, not a walk over every member. `ZADD` records a score,
`ZREVRANK` returns a place, and `ZREVRANGE 0 9` returns the top ten.

| Place  | Postgres | Redis    |
| ------ | -------- | -------- |
| 10th   | 0.13 ms  | 0.030 ms |
| Middle | 1,580 ms | 0.030 ms |
| Last   | 948 ms   | 0.029 ms |

The time is the same at every place, and most of it is the round trip from the
client.

Redis runs commands on one core. We sent it the traffic of a busy evening, ten
new scores and ten places for each top ten:

| Load                    | Requests a second  | Middle         | Slowest 1% | Redis core used |
| ----------------------- | ------------------ | -------------- | ---------- | --------------- |
| 2,000 matches a second  | 42,000             | 0.15 ms        | 0.34 ms    | 0.38            |
| As fast as it comes     | 361,000 to 369,000 | 3.2 ms         | 4.8 ms     | 1               |
| 20,000 matches a second | 420,000            | 0.41 to 0.76 s | 1.25 s     | 1               |

One core serves about 8.6 times the question's traffic. Past that, every request
is still answered, but each waits in line behind the others.

> **Common mistake:** sizing a sorted set by the steps of its skip list, about
> 25 for 25 million members. Those steps are in memory and cost almost nothing.
> The round trip and the single core set the limit, so state requests a second.

## Deep dive: Redis loses the set

Redis restarts and its set is empty. Players are playing.

- **What breaks:** if the set were the only copy, a season of points is gone.
  Snapshots to disk help, but they lose the writes since the last one.
- **Fix:** the game server writes to the table first and to the set second. The
  table is the truth. After a loss, read the table in batches and fill a new
  set. Scores that arrive meanwhile go to both, and the higher score wins. This
  works because points only go up in our game. If they can go down, keep the score
  with the newer time.
- **Cost:** every score is written twice, and the board is missing for as long
  as the rebuild takes. If a server stops between the two writes, the board misses
  that score until the player's next match.

Our load test wrote to the set only. Test the table at 20,000 writes a second too.

We stopped Redis with its data gone, started it empty and rebuilt the set from
the table:

| Players    | Time       | Memory | Per player |
| ---------- | ---------- | ------ | ---------- |
| 25,000,000 | 39 to 42 s | 649 MB | 26 bytes   |

A replica of Redis that takes over at once makes the gap shorter. It also
copies a mistaken delete at once, so the rebuild from the table is still the
plan. See [replication](../concepts/replication.md).

## Deep dive: equal points

Two players reach 1,500 points. The one who got there first must be above, and
the two must never swap.

- **What breaks:** a sorted set orders equal scores by the member's name. That
  is a fixed order, but not the earlier player first.
- **Fix:** put the tie rule into the score. Points take the high bits, and the
  seconds left in the season take the low bits. More points sort higher. Among
  equal points, more time left means the player got there earlier, and sorts
  higher.
- **Cost:** the score is a double, which counts every whole number exactly only
  up to 2^53. A season of 90 days is 7.8 million seconds, which fit in 23 bits,
  enough for 97 days. That leaves 30 bits, about a billion points.

We put 100,000 players with only 100 point values into a set. All 100,000 came
back in order, and the largest score, 2^53 − 1, was exact. A points field of 31
bits would pass 2^53, and two scores one apart would become the same number.

## Other designs that work

- **Buckets of points.** Count the players at each point value, 12,587 values in
  our season. A place is the sum of the buckets above, plus the place inside the
  bucket. It fits in a database, and the top of each bucket is still needed for
  ties.
- **Split the board.** One board for each region or level, each on its own
  Redis. A global place then adds the counts from every board, or becomes an
  estimate such as "top 3%".
- **Exact places only near the top.** Players far down rarely care whether they
  are 12,400,001st. Show the top 10,000 exactly and a percentile below.

## Say it in a minute

"A place is a count of players above. An index keeps scores in order but cannot
count, so a database reads 12 million entries for the middle player, which took
1.6 seconds. I keep the order in a Redis sorted set: its skip list counts while
it walks, and a place took 0.03 ms. 2,000 matches a second is 42,000 requests,
and one Redis core took 360,000. The table stays the truth: the game server
writes there first, and a lost set comes back from it in under a minute. The
score packs points and the seconds left into one double, 30 bits and 23, so
equal points keep the earlier player above."

Now say it yourself in [the practice question](https://lab.rising.sh/practice/leaderboard/).

## Built and measured

We built the board on Postgres and Redis with 25 million players and measured
each step twice. The code, the results and the guesses the numbers proved wrong
are in the [leaderboard experiment](../../../../experiments/leaderboard/).
