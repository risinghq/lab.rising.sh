---
topic:
  title: Social news feed
  summary: Show each person the newest posts of the accounts they follow, when some accounts have millions of followers.
  group: people
  order: 1
concepts: [feed-fan-out, read-through-caching, queues-and-retries]
questions:
  - id: copy-or-gather
    ask: >-
      50 million people open their feed 8 times a day. They write 10 million posts a day, and
      an author has 200 followers on average. Where do you do the work of bringing posts
      together?
    options:
      - text: When the feed is opened. Ask for the newest posts of each followed account.
        why: >-
          That is 400 million feeds with about 200 lookups each, so 80 billion a day. Copying
          costs 2 billion writes.
      - text: When the post is written. Add its id to the list of every follower.
        right: true
        why: >-
          10 million posts × 200 followers is 2 billion writes, and each feed becomes one
          read. People read far more often than they write.
      - text: Once a night, for everybody, when the servers have little to do.
        why: A post from the morning would show up the next day. People expect it in seconds.
  - id: star
    ask: >-
      An account with 20 million followers posts. Your workers add 500,000 ids a second to the
      lists. Every post should arrive within a few seconds. What do you change?
    options:
      - text: Store that post once, and merge it in when a follower opens the feed.
        right: true
        why: >-
          Otherwise the last follower gets the post after 40 seconds. There are few such
          accounts, so the merge stays cheap.
      - text: Use ten times as many workers.
        why: >-
          The post still costs 20 million writes, and the lists' storage must take them. The
          next account has 60 million followers.
      - text: Stop copying, and gather every feed on read.
        why: This makes every feed slow because of a handful of accounts.
      - text: Copy it to the followers in a random order, so it is fair.
        why: The order changes who waits. The work stays the same.
  - id: list-content
    ask: What do you store in the list of each reader?
    options:
      - text: The whole post with text and pictures, so one read is enough.
        why: >-
          An edit or a delete must then change thousands of copies. The same text is also
          stored once for each follower.
      - text: The ids of all posts since the account was opened.
        why: Almost nobody scrolls past a few hundred. The rest of the list costs memory for nothing.
      - text: The ids of the newest few hundred posts.
        right: true
        why: >-
          The feed takes the texts by id from a cache. An edit changes one row, and older posts
          can be gathered on read for the few who go there.
  - id: page-two
    ask: >-
      A person reads 20 posts and scrolls on. Meanwhile 3 new posts arrived, and page 2 begins
      with 3 posts they have just seen. Why?
    options:
      - text: The cache is old, so it needs a shorter lifetime.
        why: A fresh list has the same fault. The new posts pushed the old ones down.
      - text: Page 2 asks to skip 20 posts. It should ask for posts older than the last one seen.
        right: true
        why: >-
          New posts change what "the first 20" are. The id of the last post stays in its place,
          whatever arrives above it.
      - text: The workers copied three posts twice.
        why: Then page 1 would show doubles too. Here the list moved between two reads.
  - id: own-post
    ask: >-
      A person writes a post, returns to the feed and does not see it. The workers are 4
      seconds behind. What is the smallest fix?
    options:
      - text: Wait with the answer until all followers have the post.
        why: The author then waits for hundreds of writes they do not care about.
      - text: Let the author's own new posts skip the list, and merge them in on read.
        right: true
        why: >-
          Only the author expects the post at once. One more lookup of their own posts shows
          it, and the followers get it 4 seconds later.
      - text: Show a message that the feed may be a little old.
        why: They still think that the post is lost, and many write it again.
---
