---
title: Front page
level: intermediate
summary: Serve a front page with live like counts to a million people at once, with as few servers as you can.
brief: >-
  Design a news site whose front page lists the 20 newest posts with their like
  counts. A million people are online at the same time. Start with one server,
  and add another only when you can say which limit it met.
scale:
  - figure: 1M
    label: people online at the same moment
  - figure: 25s
    label: between two pages of one person
  - figure: "15:1"
    label: pages opened for every like
  - figure: 50K
    label: likes on a popular post
functional:
  - Open the front page and see the 20 newest posts with their like counts.
  - Open a post.
  - Like a post, once per person.
  - Editors publish posts.
nonFunctional:
  - A page takes under 500 ms at p95 and under 1 second at p99.
  - A confirmed like is never lost.
  - A like count may be 1 second old.
  - Holds 1 million open connections.
outOfScope:
  - Comments and search.
  - A feed chosen for each person.
  - Images and video.
concepts:
  - capacity-arithmetic
  - hot-counters
  - read-through-caching
  - resource-apis
lesson: front-page
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the site must do, in three to five short sentences. Cover what a
      reader without an account can do, who may like a post and how often, and
      where new posts come from.
    points:
      - id: read-pages
        required: true
        text: A reader opens the front page and a post.
        ask: A reader arrives without an account. What can they see and do?
        answer: A reader opens the front page, sees the 20 newest posts with their likes, and opens one.
      - id: like
        required: true
        text: A reader likes a post, and it counts once.
        ask: Who may like a post? What happens when they tap the button again?
        answer: A signed-in reader likes a post. Liking it again changes nothing.
      - id: publish
        required: true
        text: An editor publishes a post.
        ask: Where do the posts come from, and where does a new one appear?
        answer: An editor publishes a post, and it appears at the top of the front page.
      - id: core-scope
        required: false
        text: The list names what is out of scope.
        answer: Comments, search and personal feeds are out, so everyone sees the same front page.
  - kind: non-functional
    minutes: 5
    prompt: >-
      Turn a million people into requests a second, then into CPU time for each
      request on an 8-core server. Say what may be out of date, and by how much.
    points:
      - id: request-rate
        required: true
        text: People turned into requests a second.
        ask: A million people are online. How many requests a second is that, likes included?
        answer: 1 million people at one page every 25 seconds is 40,000 pages a second. One like per 15 pages adds 2,667, so about 42,700 requests a second.
        concept: capacity-arithmetic
      - id: cpu-budget
        required: true
        text: A CPU budget for each request.
        ask: One server has 8 cores. How much CPU time may each request use?
        answer: 8 cores divided by 42,700 requests is about 187 µs of CPU for each one.
        concept: capacity-arithmetic
      - id: freshness
        required: true
        text: What may lag, and what may not.
        ask: Which numbers on the page may be a little old, and by how much? What may never be lost?
        answer: The count and the list of posts may be 1 second old. A like that was confirmed must be on disk.
      - id: latency
        required: false
        text: A latency target at a percentile.
        answer: Under 500 ms at p95 and under 1 second at p99, at peak load.
  - kind: entities
    minutes: 2
    prompt: >-
      Name each thing the site must remember, and what it holds. Say where the
      number of likes on the front page is kept, and what stops one person from
      liking a post twice.
    points:
      - id: post
        required: true
        text: The post and what it holds.
        ask: The front page shows a title, a summary and a number of likes. Where is each of them stored?
        answer: "Post: id, title, summary, body, author, published at, and a running total of its likes."
      - id: like-entity
        required: true
        text: A like that can exist only once per person and post.
        ask: What does one stored like look like? What stops the same person from having two?
        answer: "Like: post id and person id, which together are the primary key."
        concept: hot-counters
      - id: person
        required: false
        text: The person who reads, likes or publishes.
        answer: "Person: the account behind the session."
  - kind: api
    minutes: 4
    prompt: >-
      Give the calls a reader's browser makes for the front page, for one post
      and for a like, with what each returns. Say what a like that is sent twice
      returns, and how you know whose like it is.
    points:
      - id: read-endpoints
        required: true
        text: Endpoints for the front page and for one post.
        ask: Which calls does a reader's browser make, and what does each one return?
        answer: GET /posts returns 200 with the 20 newest posts. GET /posts/{id} returns 200 with the post, or 404.
        concept: resource-apis
      - id: like-endpoint
        required: true
        text: A like that is safe to send twice.
        ask: The phone gets no answer and sends the like again. What does your API return the second time?
        answer: PUT /posts/{id}/like returns 204 every time, and 404 for an unknown post. PUT fits because repeating it leaves the same result.
        concept: resource-apis
      - id: person-from-session
        required: true
        text: The person comes from the session.
        ask: I write my own request and put your name in it. Whose like is stored?
        answer: The server reads the person from the bearer token and answers 401 without one. The body never names the person.
        concept: resource-apis
      - id: publish-endpoint
        required: false
        text: An endpoint for editors.
        answer: POST /posts with title, summary and body returns 201 with the new id.
        concept: resource-apis
  - kind: design
    title: Open the front page and see the newest posts with their likes
    minutes: 4
    scenario: A reader opens the site. The newest post went up two minutes ago and has 50,000 likes.
    prompt: >-
      Follow the request from the browser to the stored posts and back. Say what
      happens at each stop, and how many rows the database reads to show the
      50,000.
    points:
      - id: read-path
        required: true
        text: The path from the reader to the stored posts and back.
        ask: Follow one request from the browser to the stored posts and back. What happens at each stop?
        answer: The server reads the 20 newest posts by id from Postgres, writes the page, compresses it and answers.
      - id: stored-total
        required: true
        text: The like count is read, not counted.
        ask: The newest post has 50,000 likes. How many rows does the database read to show that number?
        answer: One, the row of the post, which carries a running total. The page does not count 50,000 likes.
        concept: hot-counters
  - kind: design
    title: Like a post, once per person
    minutes: 4
    scenario: A reader taps the like button. The network is slow, so the phone sends the request twice.
    prompt: >-
      Follow both requests. Say what you write for one like, what the second
      request changes, and when the phone gets its answer. Then say what is left
      if the server crashes in the middle.
    points:
      - id: one-transaction
        required: true
        text: The like and the total change together.
        ask: What do you write for one like? What if the server crashes halfway through?
        answer: One transaction inserts the like and adds one to the post's total, so they cannot disagree.
        concept: hot-counters
      - id: second-like
        required: true
        text: The second request adds nothing.
        ask: The second request arrives. Which part of your design notices, and what happens to the total?
        answer: The primary key refuses the second like. The total grows only by the rows that were inserted.
        concept: hot-counters
      - id: durable-answer
        required: true
        text: The answer comes after the commit.
        ask: At which moment does the phone get its answer? The server loses power a millisecond later. Is the like still there?
        answer: The server answers 204 after the commit, so a crash loses no like that was confirmed.
  - kind: design
    title: Publish a post
    minutes: 2
    prompt: >-
      An editor presses publish. Follow the post until a reader sees it on the
      front page. Say what puts it at the top, and how long that may take.
    points:
      - id: handles-request
        required: true
        text: How a new post reaches the front page.
        ask: An editor presses publish. When does a reader see the post, and what puts it at the top?
        answer: POST /posts inserts the post. The front page orders by id, so it shows the post the next time the page is read, within a second.
  - kind: deep-dive
    title: One post takes off
    minutes: 5
    prompt: >-
      More than a quarter of 2,700 likes a second go to one post. What stops
      first, and why does a second server not help?
    points:
      - id: row-lock
        required: true
        text: Names the lock and how long it lasts.
        ask: Two likes for this post arrive together. What does the second one wait for, and for how long?
        answer: Every like updates the same row and holds its lock until the commit is on disk. The likes of that post wait in line, one disk write each, whichever server sent them.
        concept: hot-counters
      - id: group-likes
        required: true
        text: A fix that keeps confirmed likes safe.
        ask: After your fix, how many times a second is that row written? Which likes does a crash lose?
        answer: Each server process sends one transaction at a time and puts all waiting likes in the next one. The row is locked once per group, and the answers go out after the commit.
        concept: hot-counters
  - kind: deep-dive
    title: The same page, 20,000 times a second
    minutes: 5
    prompt: >-
      Half of the requests ask for the same front page. Which work repeats, what
      do you keep, and for how long?
    points:
      - id: keep-finished-page
        required: true
        text: Keeps the finished page for a short time.
        ask: What exactly do you keep, and where? Which work is left for the next request?
        answer: Each process keeps the compressed page for 1 second. With eight processes the query, the writing and the compression run 8 times a second instead of 20,000.
        concept: read-through-caching
      - id: one-refill
        required: true
        text: One request refills it.
        ask: Your copy becomes too old while hundreds of requests arrive. What does the database see?
        answer: When the page is too old, one request reads the new one and the others wait for it, so the database never sees the crowd.
        concept: read-through-caching
      - id: per-process
        required: false
        text: Counts the refills over every process.
        answer: Eight processes each refill the page once a second, so Postgres sees 8 reads of it a second.
        concept: per-node-caches
  - kind: deep-dive
    title: A million open connections
    minutes: 4
    prompt: >-
      The server uses a quarter of its CPU, and new visitors cannot connect. What
      do you check?
    points:
      - id: other-limits
        required: true
        text: Names limits that are not CPU.
        ask: The CPU is nearly idle. What else on the machine does each open connection use up?
        answer: The open-file limit of the process, the firewall's connection table and the memory for each connection. Raise them before launch and test with real connections.
        concept: capacity-arithmetic
      - id: second-server
        required: false
        text: Says why to run two servers anyway.
        answer: One server carries the load, but a restart would close a million connections. Two servers, each able to carry everything, and a Postgres standby keep the site up.
        concept: dependency-failure
---

One **server** runs eight processes that share a port. **Postgres** holds the
posts and the likes. A second server and a standby are there for failures, not
for the load.

```mermaid
flowchart LR
  Client --> LB[Load balancer]
  LB --> S[Server: 8 processes]
  LB -.-> S2[Second server]
  S --> K[Finished pages, kept 1 s]
  K -->|once a second per page and process| PG[(Postgres: posts, likes)]
  S -->|likes, in groups| PG
  PG -.-> SB[(Standby)]
```

## Opening a page

`GET /posts` reaches any process. If its finished page is under 1 second old, it
sends that. If not, one request reads the 20 newest posts with their totals,
writes the page and compresses it, and the others wait for it. `GET /posts/{id}`
works the same way for each post.

## Liking a post

`PUT /posts/42/like` carries the session. The like joins the ones that wait in
its process. One transaction inserts them all, skips those that already exist,
and adds the number of new ones to each post's total. After the commit, every
caller gets its `204`.

## Numbers

1 million people at one page every 25 seconds, and one like per 15 pages, make
about 42,700 requests a second. Eight cores allow 187 µs for each. A fresh
page costs the server about 190 µs and Postgres about 200. A kept one costs 24 and 5.
Likes add 230 million rows a day if the peak never ends, about 14 GB.

## Trade-offs

- A kept page shows counts up to 1 second old. The reader's own like shows at
  once, because the browser changes the button itself.
- A stored total is a second copy of a fact. Only the transaction that stores
  the likes may change it.
- A CDN that keeps the page for 1 second takes most page requests away from the
  server. It is the next step if the site grows.
