---
title: Social feed
level: intermediate
summary: Show each person the newest posts of the accounts they follow, when some accounts have millions of followers.
brief: >-
  An app shows its members what the people they follow have written. A member
  opens it, sees the newest posts first, and scrolls until they are bored. Most
  accounts have a few hundred followers. A few singers and football players have
  millions. Design the feed and the writing of a post.
scale:
  - figure: 50M
    label: people open the app on an average day
  - figure: "8"
    label: times a day each of them opens the feed
  - figure: 10M
    label: posts a day
  - figure: "200"
    label: followers of an average author, and accounts that an average member follows
  - figure: 20M
    label: followers of the largest account
functional:
  - Write a post, and edit or delete it.
  - Show the newest posts of the accounts that a member follows, and older ones as they scroll.
  - Follow an account, and stop following it.
nonFunctional:
  - The first page of the feed is ready in under 300 ms.
  - A post reaches the feeds of its followers within a few seconds, even when a famous account posts.
  - A post that was accepted is never lost. A feed that misses a post for a minute is fine.
outOfScope:
  - Choosing the order by taste instead of by time.
  - Storing pictures and video.
  - Comments and likes.
  - Advertisements.
concepts:
  - feed-fan-out
  - read-through-caching
  - queues-and-retries
lesson: social-feed
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the app must do, in three to five short sentences. Cover what an
      author can do with a post, now and later, which posts a feed shows and in
      which order, and how the app knows whose posts to show.
    points:
      - id: write-post
        required: true
        text: What an author can do with a post.
        ask: What can somebody do with a post, today and after it is out?
        answer: A member writes a post, and can edit or delete it later.
      - id: read-feed
        required: true
        text: What a feed shows, and in which order.
        ask: A member opens the app. Whose posts are there, and which one is at the top?
        answer: The posts of the accounts that the member follows, with the newest first. Scrolling shows older ones.
      - id: follow
        required: true
        text: How an account gets into the feed.
        ask: How does the app know whose posts a member wants?
        answer: A member follows an account, and can stop.
      - id: order-by-time
        required: false
        text: Leaves out an order by taste.
        answer: Sort by time. An order by interest is a second system that takes this list as its input.
  - kind: non-functional
    minutes: 3
    prompt: >-
      Give each quality a number. Cover how long the first page may take and for
      which share of members, how many feeds are opened and posts written a
      second, and how late a new post may appear.
    points:
      - id: time-to-open
        required: true
        text: A time for opening the feed.
        ask: How long may the first page take? For which share of the members?
        answer: Under 300 ms at p99, at our servers.
      - id: reads-and-writes
        required: true
        text: Feeds and posts in numbers.
        ask: How many feeds are opened a second, and how many posts are written? What does that say about the design?
        answer: 400 million feeds a day, about 4,600 a second, and 10 million posts, about 116 a second. That is 40 feeds for each post, so the work belongs on the side of the writer.
        concept: capacity-arithmetic
      - id: few-seconds
        required: true
        text: How late a post may appear.
        ask: A friend posts. When must it be in the feed? What may go wrong, and what may not?
        answer: After a few seconds. A feed may miss a post for a minute, but a post that was accepted is never lost.
      - id: famous-accounts
        required: false
        text: Names the accounts that do not fit the average.
        answer: The average is 200 followers, and the largest account has 20 million. A design for the average fails there.
  - kind: entities
    minutes: 2
    prompt: >-
      Name each thing the app must remember, and what it holds. Cover a post and
      who should see it. Then say what you could prepare for each member in
      advance, and work out the memory for everybody.
    points:
      - id: post-and-follow
        required: true
        text: The post, and who follows whom.
        ask: What do you store about a post? And what tells you who should see it?
        answer: "Post: id, author, text, time. Follow: follower and account. An index on each side answers who follows this account, and whom this member follows."
      - id: list-per-member
        required: true
        text: A list of posts for each member, and its size.
        ask: What can you prepare for a member before they open the app? How much memory is that for everybody?
        answer: "Feed list: the member, and the ids of the newest 200 posts for them, about five days. In a Redis list that is 2 KB a member, or 105 GB for 50 million, so it is split over several machines. It can be built again from posts and follows."
        concept: feed-fan-out
  - kind: api
    minutes: 4
    prompt: >-
      Give the call that writes a post and the call that opens the feed, with
      what goes in and what comes back. Say what a post that is sent twice does,
      and how much one page of the feed returns.
    points:
      - id: write-calls
        required: true
        text: The call that writes a post, and a repeat of it.
        ask: How does the app send a post? The phone loses the answer and sends it again. What happens?
        answer: POST /posts with the text and a key that the app made. It returns 201 with the id, and the same key returns the same post.
        concept: resource-apis
      - id: feed-call
        required: true
        text: The call for the feed, with a limit.
        ask: Write the call that opens the feed. What does it return, and how much of it?
        answer: GET /feed returns the newest 20 posts and a cursor for the next page.
        concept: resource-apis
      - id: follow-call
        required: false
        text: Following as a call that can be repeated.
        answer: PUT /following/{account} and DELETE /following/{account}. Both give the same result the second time.
        concept: resource-apis
  - kind: design
    title: Write a post
    minutes: 5
    scenario: >-
      Wanjiru has 300 followers and posts a picture of a cake. They will open
      their feeds at different times during the day.
    prompt: >-
      Say what must be done when Wanjiru reads "posted", and what can wait. Then
      say when you do the work that puts the post in front of 300 followers, and
      why then.
    points:
      - id: post-is-safe
        required: true
        text: The post is stored before the answer, and the rest happens later.
        ask: What must have happened when Wanjiru reads "posted"? What can wait?
        answer: The service stores the post and a job in one transaction, and answers. The copying comes after that.
        concept: queues-and-retries
      - id: copy-to-lists
        required: true
        text: The work for the followers is done now, not when they read.
        ask: All 300 followers will open their feeds today. When do you do the work that puts the cake in front of them?
        answer: Workers add the id of the post to the list of every follower. That is 2 billion small writes a day. Gathering 200 accounts for each of 400 million feeds would be 80 billion reads.
        concept: feed-fan-out
      - id: same-job-twice
        required: false
        text: A job that runs twice does no harm.
        answer: A plain list may then hold an id twice, and the server removes the double when it reads. A sorted set refuses the second one by itself, but takes five times the memory.
        concept: queues-and-retries
      - id: skip-the-absent
        required: false
        text: No work for people who do not come.
        answer: Skip members who have not opened the app for a month, and build their list when they return.
        concept: feed-fan-out
  - kind: design
    title: Open the feed
    minutes: 5
    scenario: >-
      Teemu opens the app on the bus. He follows 200 accounts. Wanjiru has just
      corrected a spelling mistake in her post.
    prompt: >-
      Say what the server reads first to find Teemu's 20 posts, and where it
      gets their text. Then say what Wanjiru's correction had to change.
    points:
      - id: read-one-list
        required: true
        text: One read finds the posts.
        ask: What does the server read first to know which 20 posts to show Teemu?
        answer: It reads the first 20 ids of his list, which is one read in memory.
        concept: feed-fan-out
      - id: text-by-id
        required: true
        text: The list does not hold the text.
        ask: 300 lists mention Wanjiru's post. Where does Teemu's feed get its text, and what did her correction have to change?
        answer: The list has only ids. The texts come by id from a cache, or from the database. A correction changes one row and one copy in the cache.
        concept: read-through-caching
      - id: bounded-list
        required: false
        text: The list has an end.
        answer: Keep the newest 200 ids. Few people scroll further, and their older posts can be gathered from the accounts they follow.
        concept: feed-fan-out
  - kind: design
    title: Scroll on
    minutes: 3
    scenario: >-
      Teemu has read 20 posts and scrolls on. In the meantime three new posts
      arrived, and the author of post 24 deleted it.
    prompt: >-
      Say what the app sends to ask for page 2, and which post comes first
      there. Then say how post 24 stays away, though many lists still name it.
    points:
      - id: after-last-seen
        required: true
        text: Where page 2 begins.
        ask: What does the app send to get page 2? Which post comes first, now that three new ones are at the top?
        answer: The app sends the id of the last post that Teemu saw, and gets the posts older than that one. Skipping 20 would show three of them again.
        concept: resource-apis
      - id: deleted-post
        required: true
        text: A deleted post is not shown, although its id is still in lists.
        ask: The id of post 24 is in hundreds of lists. How do you make sure that Teemu does not see it?
        answer: Its text is gone or marked as deleted, so the server leaves the id out and takes one more. No list has to change.
        concept: feed-fan-out
  - kind: deep-dive
    title: Twenty million followers
    minutes: 5
    prompt: >-
      A singer with 20 million followers posts. Your workers add 500,000 ids a
      second to the lists, and finish one post before they start the next. For a
      while nobody else's posts arrive anywhere. What happened, and what do you
      change?
    points:
      - id: queue-is-blocked
        required: true
        text: Says how long the copying takes, and who waits.
        ask: How long do the workers need for this one post? What happens to all the other posts?
        answer: 20 million ids at 500,000 a second take 40 seconds. The other posts wait behind them in the queue.
        concept: feed-fan-out
      - id: take-turns
        required: false
        text: Lets the other posts through.
        answer: A worker copies a part of the big post, puts it behind the other posts and takes the next one. The other posts then arrive at once. The singer's own followers still wait 40 seconds.
        concept: queues-and-retries
      - id: merge-on-read
        required: true
        text: Treats these few accounts differently.
        ask: More workers only help until the next account with 60 million followers. Can you avoid the 20 million writes?
        answer: Do not copy the posts of such accounts. When a member opens the feed, read the newest posts of the few famous accounts they follow, from a cache, and merge them with the list by time.
        concept: feed-fan-out
      - id: where-the-border-is
        required: false
        text: Chooses the border with a number.
        answer: A post may take a few seconds to arrive. At 500,000 ids a second, a post for 1 million followers is in all lists after two seconds. So accounts above 1 million followers are not copied.
        concept: feed-fan-out
  - kind: deep-dive
    title: Where is my post?
    minutes: 4
    prompt: >-
      The workers are four seconds behind. An author posts, returns to their own
      feed and does not see the post. Many of them write it a second time. What
      is the smallest change that stops this?
    points:
      - id: saved-not-copied
        required: true
        text: Says where the post is at that moment.
        ask: Is the post lost? Where is it, and where is it not yet?
        answer: It is safe in the database. Its id is not in the lists yet, because the job still waits in the queue.
      - id: own-posts-on-read
        required: true
        text: Helps the author only, and at once.
        ask: Who notices these four seconds? Can you fix it for them without making the workers faster?
        answer: Merge the author's own newest posts into their feed on every read. It is one more lookup, and the followers still get the post four seconds later.
        concept: feed-fan-out
      - id: watch-the-queue
        required: false
        text: Knows when four seconds become forty.
        answer: An alarm fires on the age of the oldest job in the queue, because that is the delay that people see.
        concept: queues-and-retries
  - kind: deep-dive
    title: A machine full of empty lists
    minutes: 5
    prompt: >-
      The lists are split over ten machines. One of them restarts with empty
      memory in the evening, when 15,000 feeds are opened a second. Five million
      members now have no list. What do they see, and what happens to the
      database?
    points:
      - id: missing-is-not-empty
        required: true
        text: A missing list is built again.
        ask: The server finds no list for a member. How does it know that this is not a new member who follows nobody? What does it do?
        answer: No list is different from an empty list. The server gathers the newest posts of the accounts that the member follows from the database, and stores the list again. Nothing was lost.
        concept: feed-fan-out
      - id: limit-the-building
        required: true
        text: Protects the database while the lists are built.
        ask: One feed in ten now needs about 200 lookups. How many are that a second, and what stands between them and the database?
        answer: 1,500 feeds a second with 200 lookups each are 300,000 a second. Only a fixed number of lists is built at the same time. The others get the famous accounts or an older page, and try again.
        concept: dependency-failure
      - id: second-copy
        required: false
        text: Makes it rare.
        answer: Each machine has a replica that takes over, so a restart does not empty any list.
        concept: replication
---

**Postgres** has the posts and who follows whom. **Feed lists** in Redis hold the
ids of the newest 200 posts for each member. **Workers** add each new post to the
lists of its followers. A **post cache** has the texts by id.

```mermaid
flowchart LR
  A[Author] -->|post| S[Feed servers]
  M[Member] -->|open, scroll| S
  S -->|post and job| PG[(Postgres: posts, follows)]
  PG -->|jobs| W[Workers]
  W -->|add id| L[(Redis: feed lists)]
  S -->|newest ids| L
  S -->|texts by id| C[(Redis: posts)]
  C -.->|missing| PG
```

## A new post

The server stores the post and a job in one transaction and answers. A worker
reads the followers and adds the id to each list. It skips members who have not
come for a month. A post with many followers is copied in parts, and other posts
go in between. The post of an account with more than 1 million followers is not
copied.

## A feed

The server reads 20 ids from the member's list. It adds the newest posts of the
famous accounts that the member follows, from a copy in its own memory, and the member's own. It sorts them by
time, then takes the texts by id from the cache. An id without a text is a
deleted post, so the server leaves it out.

The next page asks for posts older than the last one seen. New posts at the top
do not move it.

## When something fails

If the workers stop, feeds are old but open as fast as before, and the jobs
wait. If a machine with lists is lost, its replica takes over. Without one, a
list is built again when its member opens the feed, and only a fixed number are
built at once. If Postgres is down, people can still read what the lists and the
cache hold, and nobody can post.

## Trade-offs

- Copying on write costs 2 billion small writes a day. It saves 80 billion reads.
- Famous accounts make every read a little slower, because their posts are
  merged in. In our test, a page cost over half as much again, even with a copy of
  the famous posts in each server.
- A member who stops following an account still has its ids in the list. The
  server filters them on read until the list has moved on.
