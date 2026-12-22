---
title: Game leaderboard
summary: 25 million players in Postgres and in a Redis sorted set, with each player's place counted, the board rebuilt after a crash, and the traffic of 2,000 matches a second.
source: https://lab.rising.sh/practice/leaderboard/
started: 2026-12-16
question: leaderboard
status: done
lesson: "Keep the scores in the database and the order in a sorted set. The set finds any place in 0.03 ms, one core of it serves several times the traffic, and it comes back from the table in under a minute."
---

## Brief

Our drill on a game leaderboard made claims about why counting is slow, what a
sorted set costs, how long a lost board takes to rebuild, and how one number
can hold a tie rule. Nobody had tried them. This experiment builds the board
and measures each claim.

## Design

- Every match writes the players' new scores to a table in Postgres first. The
  table is the truth.
- A Redis sorted set holds each player's score. A player's place is
  `ZREVRANK`, and the top ten is `ZREVRANGE 0 9`.
- One number holds the tie rule. The points sit in the high bits, and the
  seconds left in the season sit in the low 23 bits. Equal points then rank by
  who got there first.
- When Redis loses the set, the server reads the table again and fills a new
  one.

## Build

`src/` holds the board:

- `score.ts`: the points and the time left packed into one number, and back.
- `board.ts`: a new score, a player's place, and the top of the board.
- `schema.sql`: the table of players.

`bench/` starts the servers and sends the requests:

- `lab.ts`: one Postgres on seven hardware threads, and one Redis on a thread
  of its own. It fills the table and builds the set.
- `clients.ts` and `run-clients.ts`: game servers on the other threads that
  send scores and ask places, at a fixed rate or as fast as Redis answers.
- `runs/`: one file for each test below.

`bun run measure` starts the servers, runs every test, and writes
`results.json` and the charts. It needs Linux, Postgres 18 and Redis 8.

```sh
cd experiments/leaderboard
bun run measure
```

The [lesson](../../skills/system-design/references/lessons/leaderboard.md)
goes through the design step by step, with diagrams.

## Measurements

Every test ran twice on a 24-core server (AMD EPYC 7B13) with Postgres 18.7
and Redis 8.12.2. The tables show the first time. The second agreed within a
few percent, except where the text says so. The table holds 25 million
players. Their points follow an exponential spread with a mean of 1,200, so
most sit low and few reach 20,000.

| Claim in our first text | Measured |
| --- | --- |
| Counting the players above one in the middle walks over 12 million entries. | **Yes.** 12,499,999 index entries, in 1.58 s. |
| 25 million short rows are about 1 GB. | **Yes.** The table is 1.1 GB, and each of its two indexes 0.56 GB. |
| A sorted set finds any place in well under a millisecond. | **Yes.** 0.03 ms at every place, measured from the client. |
| Sorting 25 million entries takes seconds. | **Partly.** 0.72 s in memory and 48.9 s in Postgres. Either is far too slow to run for each of 2,000 matches a second. |
| Rebuilding the set from the table takes a minute or two. | **Wrong.** It took 38.9 s, and 41.5 s the second time. |
| One number holds points and the time left. | **Yes.** 100,000 players with 100 point values listed in the right order, and the largest score is exact. |

### Counting the players above

The slow way asks Postgres how many scores are higher, with an index on the
score. The fast way asks Redis.

| Place | Postgres | Entries read | Redis |
| --- | --- | --- | --- |
| 10th | 0.133 ms | 9 | 0.0296 ms |
| 1,000th | 0.295 ms | 999 | 0.0295 ms |
| Top 1% | 32.9 ms | 249,999 | 0.0292 ms |
| Middle | 1,580 ms | 12,499,999 | 0.0298 ms |
| Last | 948 ms | 24,999,999 | 0.0293 ms |

![The time to find one player's place in Postgres and in Redis](charts/count.svg)

The index keeps the scores in order, but it does not know how many are above
each one, so Postgres reads them all. For the last player, Postgres read the
whole table instead of the index, which was faster than the middle.

Eight connections counting the middle player at once got about two answers a
second, with all seven hardware threads of Postgres busy. (`results.json` says
2.2 answers and 8.3 threads. That run divided by 10 seconds, but the last counts
ended after that.) At 2,000 matches a second, ten players each want
their place: 20,000 a second.

### Sorting everything instead

Another way is to work out every place at once, now and then. Postgres took
48.9 s to rank 25 million rows, and 42.7 s the second time. Sorting 25 million numbers in memory took
0.72 s. Either way, the places are old by the time they are ready.

### Rebuilding the set

Redis was stopped with its data gone, then started empty. The server read the
table in batches and added them to a new set.

| Players | Time | Memory | Per player |
| --- | --- | --- | --- |
| 25,000,000 | 38.9 s | 649 MB | 26 bytes |

### The traffic of a busy evening

A match has ten players. Each records a new score and asks their place, and
one player in ten asks for the top ten. 2,000 matches a second is 42,000
requests a second.

| Load | Requests a second | Middle | Slowest 1% | Redis threads |
| --- | --- | --- | --- | --- |
| 2,000 matches a second | 42,000 | 0.149 ms | 0.339 ms | 0.38 |
| 20,000 matches a second | 420,000 | 758 ms | 1,250 ms | 1.08 |
| Places only, as fast as they come | 533,421 | 2.19 ms | 3.52 ms | 1 |
| Scores only, as fast as they come | 284,321 | 4.19 ms | 5.92 ms | 1 |
| The evening mix, as fast as it comes | 360,736 | 3.23 ms | 4.77 ms | 1 |

![Requests answered each second by one Redis thread](charts/capacity.svg)

At the rate of the question, Redis used 0.38 of one thread. At ten times the
rate, it was past what one thread takes: every request was answered, but the
middle one waited 0.76 s in line. The second time it waited 0.41 s: once a
queue forms, its length depends on how long the run has been behind. The ceiling of the evening mix is about 8.6
times the question's rate.

### Ties

`score.ts` keeps 23 bits for the seconds left, enough for a season of 97
days, and 30 bits for the points. A Redis score is a double, which counts
every whole number up to 2^53 exactly, so the largest score is exact.

100,000 players with 100 point values went into a set. All 100,000 came back
in order: more points first, and among equal points, more time left first.
Three scores out of range were refused. A points field of 31 bits would pass
2^53, and two scores one apart would become equal.

### What these numbers do not show

- Redis runs with no snapshot and no append log, so a crash loses the set. The
  rebuild above is the plan for that.
- The game servers and Redis share one machine. Over a network, each request
  gains a round trip, and the clients need more connections for the same rate.
- Scores are random. A real season has bursts, like the last hour before it
  ends, and a few players who play all day.
