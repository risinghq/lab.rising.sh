---
questions:
  - id: people-to-requests
    ask: >-
      One million people are online. Each opens a page every 25 seconds. How many pages a
      second must the server answer?
    options:
      - text: 1 million
        why: That is the number of people. Most of them are reading, not asking for a page.
      - text: "40,000"
        right: true
        why: 1,000,000 ÷ 25. Likes and other requests come on top of it.
      - text: "About 12"
        why: >-
          That is 1 million pages a day. The question says a million people at the same
          moment.
  - id: count-likes
    ask: >-
      The front page shows 20 posts with their likes. It counts the rows in the likes table.
      Each post has 50,000. It was fast in your tests. Why is it slow now?
    options:
      - text: The table has no index.
        why: It has one. The database still walks a million entries of it for every page.
      - text: Your test posts had few likes, and counting costs more with each one.
        right: true
        why: >-
          With 4 likes on each post nobody sees the cost. Keep the total on the post, and
          change it in the same transaction as the like.
      - text: Twenty posts are too many for one query, so the page should show fewer of them.
        why: Twenty rows are nothing. It is the million rows behind them that cost.
  - id: hot-post
    ask: >-
      One post takes off. Each like locks its row until the disk has it, and one post
      manages about 700 likes a second. How does it get to tens of thousands?
    options:
      - text: Add more database connections.
        why: They all wait for the same row. The waiting likes then also block the pages.
      - text: Buy a machine with more cores.
        why: The likes for one row go one after the other. More cores wait in the same line.
      - text: Do not wait for the disk.
        why: A like that was confirmed can then vanish in a crash. We promised that it does not.
      - text: Collect the likes that arrive meanwhile and write them together.
        right: true
        why: >-
          The row is locked once for the whole group. In our build one post then took 70,000
          likes a second.
  - id: one-second
    ask: >-
      Everyone gets the same front page, and a like count may be one second old. What is the
      largest saving left?
    options:
      - text: Keep the finished, compressed page for one second.
        right: true
        why: >-
          Each process reads, writes and compresses the page once a second, and not once for
          each reader. In our build the server's time for a request fell from about 190 µs to 24.
      - text: Rewrite the server in a faster language, and keep the design.
        why: It makes the same work cheaper. Doing the work once removes nearly all of it.
      - text: Turn off compression.
        why: >-
          It saves CPU and costs network. The page grows from 2.2 KB to 6.0 KB for every
          reader.
  - id: idle-connections
    ask: >-
      The server uses a quarter of its CPU, and new visitors cannot connect. A million people
      keep their connection open between pages. Where do you look?
    options:
      - text: At the slowest database query.
        why: A slow query makes pages slow. These visitors do not get as far as a page.
      - text: At the limits on open files, the connection table and memory.
        right: true
        why: >-
          Each open connection needs a place in all three, even when nothing is sent. A
          million of them took about 4 GB in our test.
      - text: At the number of server processes, because one cannot answer a million people.
        why: The CPU has room, so more processes would have no more to do.
---
