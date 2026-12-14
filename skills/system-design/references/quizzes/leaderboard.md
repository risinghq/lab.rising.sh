---
topic:
  title: Game leaderboard
  summary: Show 25 million players their rank a second after each match, and keep cheaters out of the top ten.
  group: money
  order: 4
concepts: [hot-counters, sharding]
questions:
  - id: count-above
    ask: >-
      A player's rank is the number of players with a higher score, plus one. An index on the
      score exists. Why is this query slow for a player in the middle of 25 million?
    options:
      - text: The index does not help with "higher than".
        why: It does. It finds the player's place at once, and then the counting begins.
      - text: The database walks over 12 million entries to count them.
        right: true
        why: The index keeps the scores in order, and it does not know how many are above each one.
      - text: The table is too large for the disk.
        why: 25 million short rows are about 1 GB.
  - id: structure
    ask: What finds the rank of any player in well under a millisecond?
    options:
      - text: A cache of each player's rank.
        why: One new score changes the rank of everybody it passes. Millions of entries become wrong.
      - text: A sorted set in memory that also knows how many entries each step skips.
        right: true
        why: >-
          Redis has one. It finds a rank among 25 million in about 25 steps, and a new score costs
          the same.
      - text: A list in memory that is sorted again after each match.
        why: Sorting 25 million entries takes seconds, and 2,000 matches end each second.
  - id: truth
    ask: The computer with the sorted set restarts and the set is empty. What now?
    options:
      - text: The season begins again.
        why: Players lose months of work because one computer restarted.
      - text: >-
          Build it again from the scores in the database, which every match writes to first.
        right: true
        why: The database is the truth, and the set is a fast view of it. Reading 25 million rows takes a minute or two.
      - text: It cannot happen if the set has a replica.
        why: A replica helps when a computer dies. It also copies a mistaken delete at once.
  - id: ties
    ask: >-
      Two players have 1,500 points. Each time the page loads, they change places. The rule is
      that whoever reached the score first is above. What do you store?
    options:
      - text: The score, and within it the time, so that an earlier time sorts higher.
        right: true
        why: >-
          The order then never depends on chance. One number can hold both, with the points in
          front and the remaining time of the season behind them.
      - text: The score and a random number.
        why: The places stop changing, and the wrong player may be above.
      - text: Only the score. Players with the same score share a place.
        why: That is a fair rule too. It is not the rule of this game, and the page still has to draw one above the other.
  - id: cheat
    ask: The game on the phone sends "I won, 9,999,999 points". How do you protect the board?
    options:
      - text: Encrypt the message between the phone and the server.
        why: The cheater owns the phone. The app will encrypt the false score as well.
      - text: Remove scores that look too high every evening.
        why: The top ten is wrong all day, and careful cheaters stay just below the line.
      - text: The phone sends the moves, and the server works out the points.
        right: true
        why: >-
          A phone can claim anything, so the server must not need its word. Where this costs too
          much, check at least the matches that would enter the top.
---
