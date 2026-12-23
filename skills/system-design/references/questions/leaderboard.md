---
title: Game leaderboard
level: intermediate
summary: Show 25 million players their place a second after each match, keep ties in a fixed order, and get the board back when its server loses it.
brief: >-
  An online game ranks every player of a season. After each match, the ten
  players in it see their new place among everyone, and the home screen shows
  the top ten. A season lasts 90 days. Two players with the same points must
  not swap places, and the one who got there first is above. Design how the
  scores are stored, how a player's place is found, and what happens when a
  server is lost.
scale:
  - figure: 25 million
    label: players in a season
  - figure: "2,000"
    label: matches end each second at the busiest hour
  - figure: "10"
    label: players in each match
  - figure: 1 second
    label: from the end of a match to the new place
functional:
  - Record the new points of each player after a match.
  - Show a player their place among everyone.
  - Show the top ten.
  - Start a new season with an empty board.
nonFunctional:
  - A player sees their new place within a second of the match.
  - Equal points always rank in the same order, the earlier one above.
  - A lost server does not lose a season of points.
outOfScope:
  - Boards for friends or for one country.
  - Matching players for a game.
  - Rewards at the end of the season.
concepts:
  - hot-counters
  - capacity-arithmetic
  - replication
lesson: leaderboard
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the board must do, in two to four short sentences. Cover what the
      players of a match see when it ends, and what every player sees on the
      home screen.
    points:
      - id: after-match
        required: true
        text: What happens after a match.
        ask: A match ends. What does each of its players see?
        answer: Their new points, and their new place among all 25 million players.
      - id: top-ten
        required: true
        text: The top of the board.
        ask: What does every player see on the home screen?
        answer: The ten players with the most points, in order.
      - id: who-sends-points
        required: false
        text: The server decides the points.
        answer: The game's server works out the points from the match. A phone can claim any number, so the board never takes its word.
  - kind: non-functional
    minutes: 4
    prompt: >-
      Work out how many requests a second the board takes at the busiest hour.
      Say what a player's place is, as something you can compute. Then say what
      a crash may never lose.
    points:
      - id: rate
        required: true
        text: Works out the requests a second.
        ask: How many requests a second does the board take at the busiest hour?
        answer: 2,000 matches of ten players. Each player records a score and asks their place, which is 40,000 a second. With a top ten for one player in ten, about 42,000.
        concept: capacity-arithmetic
      - id: place-is-a-count
        required: true
        text: Sees that a place is a count.
        ask: What is a player's place, as a number you could compute?
        answer: One more than the number of players with more points. Every new score can change it for everyone it passes.
      - id: truth-survives
        required: true
        text: The points outlive any one server.
        ask: What may a crash never lose?
        answer: The points of every player. The order of the board can be made again from them.
  - kind: entities
    minutes: 3
    prompt: >-
      Name what you store for each player. Then say how you store the score so
      that the earlier of two equal scores is above.
    points:
      - id: player-score
        required: true
        text: A player and their score.
        ask: What do you store for each player?
        answer: "Player: id, points, and the time the points were reached."
      - id: one-number
        required: true
        text: The tie rule in one number.
        ask: How do you store the score so that the earlier of two equal scores sorts above?
        answer: One number with the points in the high bits and the seconds left in the season in the low bits. More points sort higher, and among equal points, more time left sorts higher.
  - kind: api
    minutes: 2
    prompt: >-
      Give the calls the board needs, with what goes in and what comes back.
      Cover the end of a match, one player's place, and the top of the board.
    points:
      - id: calls
        required: true
        text: The three calls.
        ask: What calls does the board need?
        answer: POST /matches/{id}/scores from the game server, GET /players/{id}/place and GET /top?count=10.
        concept: resource-apis
  - kind: design
    title: Count in the database
    minutes: 5
    scenario: >-
      The scores are in a table with an index on the score. A player's place is
      SELECT count(*) + 1 FROM players WHERE score > their score.
    prompt: >-
      Work out how many rows that query reads for a player in the middle, and
      set it against the busiest hour. Then say if it helps to compute every
      place at once, now and then.
    points:
      - id: walks-entries
        required: true
        text: Sees what the count reads.
        ask: How much does that query read for a player in the middle?
        answer: Every index entry above them, 12.5 million. The index keeps the scores in order but does not know how many lie above each one. Measured, it took 1.6 s.
      - id: top-is-cheap
        required: false
        text: Knows that the top is cheap.
        answer: The 10th place read 9 entries in 0.13 ms. Only places far from the top are slow, and those are most players.
      - id: sort-all
        required: true
        text: Sees why ranking everyone now and then fails.
        ask: Why not compute every place at once, now and then?
        answer: Postgres took 43 to 49 s to rank 25 million, so places are a minute old. A player wants their new place a second after the match.
  - kind: design
    title: A sorted set
    minutes: 6
    scenario: >-
      A sorted set in memory keeps the members in order, and each step of it
      knows how many members it skips.
    prompt: >-
      Say how the set finds one place among 25 million players, and how long
      that takes. Then check if one server is enough for the busiest hour, in
      requests and in memory.
    points:
      - id: sorted-set
        required: true
        text: Keeps the order in a sorted set.
        ask: What answers a place among 25 million in well under a millisecond?
        answer: A Redis sorted set. ZADD records a score, ZREVRANK gives a place and ZREVRANGE 0 9 the top ten. Each costs a number of steps that grows with the log of the size. Measured, a place took 0.03 ms at any place on the board.
      - id: one-core
        required: true
        text: Checks that one server is enough.
        ask: Is one Redis enough for 42,000 requests a second?
        answer: Yes. Redis runs commands on one core. Measured, that core answered about 360,000 a second of the same mix, and the question's rate used 0.38 of it.
        concept: capacity-arithmetic
      - id: memory
        required: false
        text: Works out the memory.
        answer: Measured, 25 million members took 649 MB, 26 bytes each. One machine holds it easily.
  - kind: deep-dive
    title: Redis loses the set
    minutes: 5
    prompt: >-
      The Redis server restarts and its sorted set is empty. Players are playing.
      What do you do, and how long does it take?
    points:
      - id: database-first
        required: true
        text: Writes to the database first.
        ask: Where does a match write its scores, so that nothing is lost?
        answer: To the table in the database first, then to the set. The table is the truth, and the set is a fast view of it.
      - id: rebuild
        required: true
        text: Builds the set again.
        ask: How do you get the board back?
        answer: Read the table in batches and add them to a new set. Measured, 25 million came back in 39 s. Scores written meanwhile go to both, and the higher score wins.
      - id: replica-limits
        required: false
        text: Knows what a replica fixes and what it does not.
        answer: A replica of Redis takes over at once when its server dies. It also copies a mistaken delete at once, so the rebuild from the table is still needed.
        concept: replication
  - kind: deep-dive
    title: Ties and the size of a number
    minutes: 4
    prompt: >-
      A Redis score is a 64-bit floating point number. You put the points and
      the seconds left into it. How many bits can each have?
    points:
      - id: exact-to-2-53
        required: true
        text: Knows where a double stops being exact.
        ask: Up to which whole number does a double count without gaps?
        answer: 2^53. Above it, two scores one apart can become the same number, and the tie rule is lost.
      - id: split-bits
        required: true
        text: Divides the 53 bits.
        ask: How do you divide them for a season of 90 days?
        answer: 90 days are 7.8 million seconds, which fit in 23 bits. That leaves 30 bits for points, about a billion. Measured, 100,000 players who shared 100 point values came back in the right order.
---

The game server writes each match's scores to the **table** first, then to a
**sorted set** in Redis. A place and the top ten come from the set. When the set
is lost, it is built again from the table.

```mermaid
flowchart LR
  G[Game server] -->|scores first| T[(Players table)]
  G -->|ZADD| R[(Redis sorted set)]
  P[Player] -->|place, top ten| A[Board API]
  A -->|ZREVRANK, ZREVRANGE| R
  T -.->|rebuild| R
```

## The score

One number holds the points and the seconds left in the season: points × 2^23 +
seconds. Points take the high 30 bits and the seconds the low 23, which keeps the
number below 2^53, where Redis still counts exactly. Multiplying by 10,000,000
works too, and is easier to read.

## Finding a place

`ZREVRANK` counts the members above a player by walking the set's levels, so it
does not read them one by one. A place takes about 0.03 ms.

## Losing the set

The table is the truth. The server reads it in batches and fills a new set,
which took 39 s for 25 million players.

## Trade-offs

- Every score is written twice, to the table and to the set.
- One Redis holds the whole board. When a season outgrows one core, boards
  split by region or by level, and the global place becomes an estimate.
