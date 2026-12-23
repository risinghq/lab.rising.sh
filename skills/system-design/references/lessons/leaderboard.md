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
- **Season:** 90 days of play. Each season has its own board, and the old one stays until
  its results are saved.
- **Score:** one number that sorts the way the board does. For now it is the points. The
  last deep dive adds the time to it, for players with equal points.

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
three of them:

| Place  | Time     | Entries read |
| ------ | -------- | ------------ |
| 10th   | 0.13 ms  | 9            |
| Top 1% | 34 ms    | 249,999      |
| Middle | 1,580 ms | 12,499,999   |

Eight connections asking for the middle player at once got 1.8 answers a second.
The question needs 20,000.

## Design: a list that counts as it goes

**What is missing:** a way to know how many players a jump passes, without reading them.

Think of the players as a long line, sorted by score. Above it runs a second line that
stops only at some players, like an express train. Each link has a number on it: how many
places it moves you.

```mermaid
flowchart LR
  S1[Express] -->|"+5"| E1[5th] -->|"+4"| I1[9th]
  S2[Every player] -->|"+1"| B2[1st] -->|"+1"| C2[2nd] -->|"+1"| D2[3rd]
```

To reach the 6th player, take the express for 5 places and walk 1 more. Adding the numbers
on the way gives the place, 5 + 1 = 6, and nobody counted the players in between. With more lines above, each
one faster, 25 million players take about 25 steps. This is a skip list.

Redis has it ready, as a **sorted set**: a set of names, each with a score, kept in order.

```mermaid
flowchart LR
  G[Game server] -->|1. scores| T[(Players table)]
  G -->|"2. set the score"| R[(Redis sorted set)]
  P[Player] --> A[Board API]
  A -->|"rank, top ten"| R
  classDef new fill:#dbeafe,stroke:#2563eb
  class R new
```

- `ZADD` records a score.
- `ZREVRANK` returns a place.
- `ZREVRANGE 0 9` returns the top ten.

The middle player's place took 0.028 ms, against 1,580 ms in Postgres. The time is about
the same at every place, and most of it is the trip over the network.

## Design: one core is the limit

Redis runs its commands on one core, one after another. We sent it the traffic of a busy
evening, ten new scores and ten places for each top ten:

| Load                   | Requests a second | Slowest 1% | Core used |
| ---------------------- | ----------------- | ---------- | --------- |
| 2,000 matches a second | 42,000            | 0.34 ms    | 38%       |
| As fast as it goes     | about 360,000     | 4.8 ms     | 100%      |

One core serves about 8.6 times the traffic we need. Past that, every request is still
answered, but each waits in line behind the others.

> **Common mistake:** worrying about the 25 steps. They are in memory and cost almost
> nothing. The single core sets the limit, so state requests a second.

> **A good place to stop the first time.** You have a board that answers in time. The deep
> dives below ask what happens when Redis fails and when two players are equal.

## Deep dive: Redis loses the set

Redis restarts and its set is empty. Players are playing.

- **What breaks:** if the set were the only copy, a season of points is gone.
  Copies on disk help, but they lose the writes since the last one.
- **Fix:** the game server writes to the table first and to the set second. The
  table is the truth. After a loss, read the table in batches and fill a new
  set. Scores that arrive meanwhile go to both, and the higher score wins. This
  works because points only go up in our game.
- **Cost:** every score is written twice, and the board is missing for as long
  as the rebuild takes. If a server stops between the two writes, the board misses
  that score until the player's next match.

We stopped Redis with its data gone and rebuilt the set from the table. 25 million
players took 39 to 42 s and 649 MB of memory. We did not test the table itself at 20,000
writes a second, so do that before you rely on it.

A second Redis that takes over at once makes the gap shorter. It also copies a mistaken
delete at once, so keep the rebuild too. See [replication](../concepts/replication.md).

## Deep dive: equal points

Two players reach 1,500 points. The one who got there first must be above, and
the two must never swap.

- **What breaks:** a sorted set orders equal scores by the player's name, not by who
  came first.
- **Fix:** put the time into the score, behind the points. Use the seconds left in the
  season, so an earlier player has more:

  ```text
  score = points × 10,000,000 + seconds left

  Ana, first    1,500 points, 400,000 s left    15,000,400,000
  Ben, later    1,500 points, 399,000 s left    15,000,399,000
  ```

  A player with more points is still above both, because the seconds never reach
  10,000,000.
- **Cost:** two players who get there in the same second still sort by name. The order is
  fixed, so they never swap, but it is not always the earlier one.

**How large may the number get?** Redis keeps a score as a floating-point number of 64
bits. It counts whole numbers exactly up to 2^53, about 9 × 10^15. Above that, two scores
one apart become equal. Our formula leaves room for 900 million points. An interviewer may ask
for it in bits: 23 of the 53 bits hold the seconds, and 30 hold the points.

## Other designs that work

- **Count the players at each point value.** A place is the sum of the counts above, plus
  the place among equals. Our season had 12,587 different values, so it fits in a database.
- **Rank everyone now and then.** Postgres took 43 to 49 s to rank 25 million rows. That
  is fine for a board that may be some minutes old. Ours may not.
- **Split the board.** One board for each region or level, each on its own
  Redis. A global place then adds the counts from every board, or becomes an
  estimate such as "top 3%".
- **Exact places only near the top.** Players far down rarely care whether they
  are 12,400,001st. Show the top 10,000 exactly and a percentile below.

## Say it in a minute

"A place is a count of players above. An index keeps scores in order but cannot
count, so a database reads 12 million entries for the middle player, which took
1.6 seconds. I keep the order in a Redis sorted set. Its links know how many players
they pass, so a place took 0.03 ms. 2,000 matches a second is 42,000 requests,
and one Redis core took 360,000. The table stays the truth: the game server
writes there first, and a lost set comes back from it in under a minute. The
score holds the points and, behind them, the seconds left in the season, so
equal points keep the earlier player above."

Now close the page and say it yourself.

## Built and measured

We built the board on Postgres and Redis with 25 million players and measured
each step twice. The code, the results and the guesses the numbers proved wrong
are in the [leaderboard experiment](../../../../experiments/leaderboard/).
