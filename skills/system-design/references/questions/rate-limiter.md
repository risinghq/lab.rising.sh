---
title: API rate limiter
level: foundation
order: 2
summary: Stop one customer's runaway script from using the whole API, with 30 servers that must agree on the count.
brief: >-
  A company sells weather data through an API. Each customer has a key, and each
  plan allows a number of requests a minute. Last week one customer's script got
  stuck in a loop and slowed the API for everyone. Design the part that holds
  each key to its plan.
scale:
  - figure: 50K
    label: requests a second on a busy day
  - figure: 1M
    label: keys given out, most of them quiet
  - figure: "30"
    label: servers that run the API, and any of them can get the next request
  - figure: 100–10K
    label: requests a minute, from the free plan to the largest
  - figure: 50ms
    label: time the API needs for an answer today
functional:
  - Count what each key uses, and stop it at its limit.
  - Tell a stopped client how long to wait.
  - Give every plan a limit, and let support give one customer a different one.
nonFunctional:
  - Customers do not notice the check. It costs a few milliseconds.
  - 30 servers enforce one limit, not 30 limits.
  - It keeps up with 50,000 requests a second.
  - When the limiter breaks, the API goes on working.
outOfScope:
  - Invoices.
  - Attacks on the network itself.
  - Creating keys, and requests that arrive without one.
concepts:
  - token-bucket
  - atomic-check-and-set
  - dependency-failure
  - per-node-caches
  - resource-apis
lesson: rate-limiter
steps:
  - kind: functional
    minutes: 3
    points:
      - id: hold-to-limit
        required: true
        text: Who is limited, over what time, on all servers together.
        ask: Exactly what do you count, for whom, and over what time?
        answer: A customer's key can make so many requests a minute, whichever server they reach.
        concept: token-bucket
      - id: told-to-wait
        required: true
        text: A stopped client learns what to do.
        ask: A client goes over its limit. What does it learn from you?
        answer: A client that passes its limit is refused at once and told how many seconds to wait.
      - id: who-sets-limits
        required: true
        text: Who decides the number.
        ask: Where does a key's number come from? What if one customer needs a different one?
        answer: The plan sets the limit. Support can change it for one key.
      - id: sees-usage
        required: false
        text: A client can slow down before it is stopped.
        answer: A client sees its limit and what is left with each answer.
  - kind: non-functional
    minutes: 3
    points:
      - id: cost-of-check
        required: true
        text: The time the check may take.
        ask: Every request pays for your check. How much time may it add to an answer that takes 50 ms?
        answer: Under 5 ms at p99. The API needs 50 ms, so the check stays at a tenth of it.
      - id: one-count
        required: true
        text: One limit over all servers.
        ask: A key allows 100 requests a minute, and 30 servers run the API. How many may pass in all?
        answer: A key with 100 a minute gets 100 in all. With a count on each server it could get 3,000.
        concept: atomic-check-and-set
      - id: memory-and-rate
        required: true
        text: The load on the store, and what it must remember.
        ask: How many checks a second is that, and how much memory do a million keys need?
        answer: 50,000 checks a second. At 100 bytes a key, even a million busy keys need only 100 MB.
      - id: broken-limiter
        required: true
        text: What customers see when the limiter is down.
        ask: Your limiter stops working at noon. What do customers see at one minute past?
        answer: Their requests go through. A few keys may pass their limit for a while, which is better than an API that is down.
        concept: dependency-failure
  - kind: entities
    minutes: 2
    points:
      - id: customer-key
        required: true
        text: The key, and whose it is.
        ask: A request brings a key. What must you be able to look up from it?
        answer: "Key: customer and plan."
      - id: plan-and-exception
        required: true
        text: The plan and the exception are stored apart.
        ask: Support raises one customer's limit for a week. What is stored, and how do you get back to the old number?
        answer: "Plan: name and limit. Exception: key, limit, who set it and when. Take the exception away, and the plan's limit applies again."
      - id: recent-use
        required: true
        text: What is remembered about recent use.
        ask: What do you remember about a key's last minute, and what happens if you lose it?
        answer: "Bucket: the tokens left and the time of the last change, for each key. It can be lost without harm, so it does not live with the plans."
        concept: token-bucket
  - kind: api
    minutes: 5
    points:
      - id: check-call
        required: true
        text: The question the API asks the limiter.
        ask: The API asks your limiter about one request. What does it pass in, and what does it need back?
        answer: take(key) answers yes or no, with the limit, what is left and how long to wait.
      - id: refusal
        required: true
        text: A refusal a program can understand.
        ask: Nobody reads the refusal, a program does. How does it know that it was too fast, and what to do now?
        answer: Status 429, with Retry-After in seconds and a short JSON body that says the same.
      - id: key-in-header
        required: true
        text: Where the key is read.
        ask: Where in the request is the key, and who else could read it there?
        answer: From the Authorization header. A key in the address ends up in logs and browser histories.
      - id: change-limit
        required: true
        text: How support changes one limit and takes the change back.
        ask: Which calls does the support tool make, today and when the week is over?
        answer: PUT /admin/keys/{key}/limit returns 200 with the limit that now applies. DELETE on the same path returns 204 and brings back the plan's limit.
        concept: resource-apis
      - id: usage-headers
        required: false
        text: What is left, on every answer.
        answer: Headers with the limit, the requests left and the seconds until more arrive, also on answers with status 200.
  - kind: design
    title: A request arrives
    minutes: 5
    scenario: >-
      A farm's app asks for the rain of the next hour. Its key allows 100
      requests a minute, and its last five requests went to five different
      servers.
    points:
      - id: before-the-work
        required: true
        text: The check runs before anything expensive.
        ask: Where do you stop a request that should not pass, and what has it cost you by then?
        answer: A layer in each server checks the key first. The code that reads weather data runs only after a yes.
      - id: shared-store
        required: true
        text: All servers ask the same store.
        ask: How does the sixth server know about the other five requests?
        answer: The count is in Redis, split by key over a few nodes. Every request of one key goes to the same node.
        concept: atomic-check-and-set
      - id: how-it-counts
        required: true
        text: A way to count, and its weak point.
        ask: What do you store for this key, and what changes in it with each request? When does your way let too many through?
        answer: A bucket holds up to 100 tokens and gets one back every 0.6 seconds. Each request takes one. A counter for each minute is simpler, but lets 200 through around the change of the minute.
        concept: token-bucket
      - id: forgets-quiet-keys
        required: false
        text: Quiet keys use no memory.
        answer: A full bucket says the same as no bucket, so each one expires after the time it needs to fill.
  - kind: design
    title: A client goes too fast
    minutes: 4
    scenario: >-
      The farm's app has a bug. It asks 5,000 times a second, and every refusal
      makes it ask again at once.
    points:
      - id: clear-refusal
        required: true
        text: A quick, clear no.
        ask: What does the first refused request get back, and how far did it get?
        answer: Status 429 and Retry-After. The request never reaches the weather code or its database.
      - id: wait-from-state
        required: true
        text: The waiting time comes from the stored state.
        ask: How many seconds do you tell the farm to wait? Show me how you get the number.
        answer: The bucket is empty and one token returns every 0.6 seconds, so the wait is 0.6 seconds. The header takes whole seconds, so it says 1.
        concept: token-bucket
      - id: remembers-refusal
        required: false
        text: The refusals do not all reach the store.
        answer: Each server remembers until when the key is refused, and says no from memory. The store then sees about 50 checks a second from this key instead of 5,000.
        concept: per-node-caches
  - kind: design
    title: A limit changes
    minutes: 4
    scenario: >-
      A storm is coming, and a newspaper calls support. Its key must go from 1,000
      requests a minute to 4,000 now, and back again next week.
    points:
      - id: durable-limits
        required: true
        text: Limits are kept in a database.
        ask: Where is the new limit written? What is left of it if every cache restarts tonight?
        answer: Plans and exceptions are rows in Postgres. Losing the buckets is harmless, and losing the limits is not.
      - id: limit-in-memory
        required: true
        text: Servers remember limits for a short time.
        ask: Every request needs its key's limit, 50,000 times a second. Where does each server read it?
        answer: Each server keeps a key's limit in memory for 60 seconds, so Postgres does not see 50,000 reads a second.
        concept: per-node-caches
      - id: tells-servers
        required: true
        text: A change reaches every server, and how fast.
        ask: Support saves the change. How long can a server go on using the old number, in the worst case?
        answer: The change is sent to all servers, and each one drops the old limit within a second. If the message is lost, the 60 seconds still end it.
        concept: per-node-caches
  - kind: deep-dive
    title: 100 tokens, 140 requests
    minutes: 5
    prompt: >-
      A test sends 200 requests with one key in 20 ms, spread over all servers.
      The limit is 100, and 140 pass. The code reads the tokens, compares, and
      writes the new number. Explain the 40 extra requests and remove them.
    points:
      - id: old-number
        required: true
        text: Says what two servers see.
        ask: Take two servers and one key with one token left. What does each of them read and write, in order?
        answer: Two servers read the same number before either one writes. Both say yes, and one of the two writes is lost.
        concept: atomic-check-and-set
      - id: one-step
        required: true
        text: Makes it one step inside the store.
        ask: What runs where after your fix? Why can no other request get in between?
        answer: A script in Redis reads, compares and takes the token. Redis runs one script at a time, so exactly 100 pass.
        concept: atomic-check-and-set
  - kind: deep-dive
    title: The limiter takes the API down
    minutes: 5
    prompt: >-
      Redis hangs for ten minutes. Each request waits two seconds for it, and the
      whole API stops, for customers who used almost nothing too. What should have
      happened?
    points:
      - id: short-wait
        required: true
        text: The wait is short, and then there is none.
        ask: How long does one request wait for Redis? What about the thousandth request during the same outage?
        answer: A check gives up after 5 ms. After several failures a circuit breaker stops asking, and tries again from time to time.
        concept: dependency-failure
      - id: yes-or-no
        required: true
        text: Chooses yes or no for that time, and says the price.
        ask: You have no answer from Redis. Does the request pass or not, and what does that choice cost?
        answer: Let requests pass, with a small bucket in each server for a thirtieth of the limit. A key whose requests reach few servers is stopped too early.
        concept: dependency-failure
      - id: fewer-outages
        required: false
        text: Makes the next outage shorter, and visible.
        answer: A copy of each Redis node takes over when it fails. An alert fires while the breaker is open, because customers will not complain.
        concept: dependency-failure
---

Each **API server** checks the key before it does any work. The tokens are in
**Redis**, where all servers see them. The limits are in **Postgres**, and the
servers remember them for a minute.

```mermaid
flowchart LR
  Client --> LB[Load balancer]
  LB --> S[API servers, ×30:<br/>check, then work]
  S -->|take a token| R[(Redis: buckets)]
  S -.->|limit, kept 60 s| PG[(Postgres: limits)]
  T[Support tool] -->|new limit| PG
  T -.->|drop the old one| S
```

## A request that passes

The server reads the key from the `Authorization` header and finds its limit in
memory. It runs one script on the Redis node that owns the key. The script adds
the tokens that came back since the last request, takes one and stores the rest.
The request goes on, and the answer says how many are left.

## A request that does not

The bucket is empty, and one token returns every 0.6 seconds. The server answers
`429` with `Retry-After: 1`, and remembers the refusal. The next requests of that
key get their no without a trip to Redis.

## A new limit

The support tool writes the exception and the name of the person who set it. Then
it tells every server to forget the key's old limit. A server that misses the
message uses the old one for up to 60 seconds.

## When Redis is down

A check waits 5 ms at most. After repeated failures the servers stop asking, and
each uses its own small bucket with a thirtieth of the limit. One of them tries
Redis again every few seconds.

## Trade-offs

- A bucket needs a script and two numbers. A counter for each minute is one
  command, and may be enough if double the limit around the minute does no harm.
- Letting requests pass during an outage keeps customers working, and leaves the
  API open to the next loop. For a login or a payment, refuse instead.
- The memory of refusals is in each server, so a busy key still costs up to 30
  checks for each token that returns.
