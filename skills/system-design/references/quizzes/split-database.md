---
concepts: [sharding, replication]
questions:
  - id: when
    ask: >-
      The database is at 85% of its CPU. 95 of 100 queries are reads, and the three slowest have
      no index. What do you do first?
    options:
      - text: Split it over 8 shards.
        why: It takes months, and joins and transactions get harder. Nothing here needs it yet.
      - text: Add the indexes, then send reads to replicas.
        right: true
        why: >-
          Both take days and can be undone. Shard when the writes or the size no longer fit one
          machine.
      - text: Move to another kind of database.
        why: The queries without an index would be slow there as well, after a year of work.
  - id: key
    ask: >-
      A tool for companies stores tasks. Nearly every query asks for the tasks of one company.
      Some ask for one person in that company. Which key do you split by?
    options:
      - text: The task's id.
        why: The tasks of one company lie on all shards, so nearly every query asks all of them.
      - text: The day the task was made.
        why: All new tasks go to the newest shard. The others are idle.
      - text: The person's id.
        why: The list of a company of 400 people then comes from many shards.
      - text: The company's id.
        right: true
        why: Nearly every query asks one shard, and a transaction inside a company stays on it.
  - id: ninth
    ask: >-
      You place rows with hash(key) % 8 and add a ninth shard. What happens?
    options:
      - text: One row in nine moves to the new shard.
        why: That would be ideal. With the division by 9, nearly every row gets another remainder.
      - text: About 8 of 9 rows have to move.
        right: true
        why: >-
          Cut the data into 1,024 parts instead, and keep a table from part to shard. The ninth
          shard then takes 113 parts, and the rest stays.
      - text: Nothing moves, and only new rows go to the ninth shard.
        why: A read looks for an old row with % 9 and finds it on the wrong shard.
  - id: giant
    ask: One company has 30% of all tasks. Its shard is at 95%, and the others are at 20%. What helps?
    options:
      - text: Give this company a shard of its own, and move the small ones away.
        right: true
        why: >-
          A table that says which part lies on which shard makes it a small change. If the
          company outgrows that shard too, split its tasks further, such as by project. A list of
          the whole company then asks each of its shards.
      - text: Use twice as many shards.
        why: A company stays whole on one shard, so this one is as full as before.
      - text: Choose a better hash function.
        why: The hash spreads companies evenly. It cannot cut one company in two.
  - id: move
    ask: You move a part from shard 2 to shard 9 while people write to it. What is the safe order?
    options:
      - text: Change the table first, and then copy the rows.
        why: Reads go to shard 9 and find nothing until the copy is done.
      - text: Copy the rows, and then change the table.
        why: What people wrote during the copy stays on shard 2 and is lost to them.
      - text: >-
          Copy, send the changes made meanwhile, stop writes to this part, wait for a marker row
          from the old shard, change the table.
        right: true
        why: >-
          Changes arrive in order, so the marker shows the rest has arrived. Only this part
          stops, for 3 to 6 ms in our test with one server. For a way back, let the changes flow from the new shard to the old one for some days.
---
