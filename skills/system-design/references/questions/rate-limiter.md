---
title: Rate limiter
level: foundation
summary: Stop one customer's runaway script from using the whole API, with 30 servers that must agree on the count.
brief: >-
  You work at a company that sells weather data through an API. Customers' apps
  call it for two things: a forecast, which is cheap, and a download of old
  weather, which costs the API as much as hundreds of forecasts.


  Each customer has a key and sends it with every request. The customer's plan
  says how many requests a minute the key may make. Support sometimes agrees a
  different number with one customer for a week or two. Anyone may also try the
  forecast without a key.


  Today 30 servers answer the requests. A load balancer in front of them sends
  each request to any server. Nothing counts the requests, so the plans are only
  a promise. Last week one customer's script got stuck in a loop and slowed the
  API for everyone.


  Design the rate limiter: the part that decides, for each request, whether the
  API answers it or refuses it.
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
  - Hold the costly history downloads to a lower limit of their own.
  - Let people try the forecast without a key, a few times a minute.
  - Give every plan a limit, and let support give one customer a different one.
nonFunctional:
  - Customers do not notice the check. It costs a few milliseconds.
  - 30 servers enforce one limit, not 30 limits.
  - It keeps up with 50,000 requests a second.
  - When the limiter breaks, the API goes on working.
outOfScope:
  - Invoices.
  - Attacks on the network itself.
  - Creating keys.
concepts:
  - token-bucket
  - atomic-check-and-set
  - dependency-failure
  - per-node-caches
  - resource-apis
lesson: rate-limiter
steps:
  - kind: functional
    minutes: 4
    prompt: >-
      Say what the limiter must do, in three to five short sentences. Cover a
      customer with a key, a costly download, a caller without a key, what a
      refused caller is told, and who sets the limits.
    points:
      - id: hold-to-limit
        required: true
        text: Who is limited, over what time, on all servers together.
        ask: Exactly what do you count, for whom, and over what time?
        answer: A customer's key can make so many requests a minute, whichever server they reach.
        concept: token-bucket
      - id: costly-calls
        required: true
        text: A costly call has a limit of its own, next to the one for the key.
        ask: One history download costs the API as much as hundreds of forecasts. What stops a key that spends its whole limit on downloads?
        answer: Downloads have a lower limit of their own, such as 10 a minute. They count toward the key's 100 too.
      - id: no-key
        required: true
        text: Who is counted when a request has no key.
        ask: Somebody tries the forecast without a key. Whose limit does that request use?
        answer: The limit of the network address it comes from, 10 a minute. People in one office share an address, so this limit is only for trying the API.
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
    prompt: >-
      Say how well the limiter must work, with a number where you can. Cover the
      time it adds to a request, how exact the count is across 30 servers, the
      load it must carry, and what callers see when the limiter itself breaks.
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
    prompt: >-
      Name each thing the limiter must remember. For each one, say what it holds,
      who changes it, and what happens if you lose it. Say also how a customer
      gets a different number for a week, and the plan's number after it.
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
        answer: "Plan: name, and a limit for each kind of call. Exception: key, kind of call, limit, who set it and when. Take the exception away, and the plan's limit applies again."
      - id: recent-use
        required: true
        text: What is remembered about recent use.
        ask: What do you remember about a key's last minute, and what happens if you lose it?
        answer: "Bucket: the tokens left and the time of the last change, for each limit of each caller. It can be lost without harm, so it does not live with the plans."
        concept: token-bucket
  - kind: api
    minutes: 6
    prompt: >-
      Two parties talk to the limiter: an API server, before it answers a
      request, and support, to change a customer's limit and later to end that
      change. Give the calls, with what goes in and what comes back. Then show the refusal the caller gets, and say how you
      know who the caller is, with a key and without one.
    points:
      - id: check-call
        required: true
        text: The question the API asks the limiter.
        ask: The API asks your limiter about one request. What does it pass in, and what does it need back?
        answer: take(caller, kind of call) answers yes or no, with the limit, what is left and how long to wait.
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
      - id: honest-address
        required: true
        text: Which address counts for a request without a key, and why the caller cannot choose it.
        ask: A load balancer stands before your servers, and any client can write any header. Which address do you count, and who wrote it?
        answer: The one our load balancer saw, which it adds at the end of X-Forwarded-For. The client can write the entries before it, so the server ignores them.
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
    prompt: >-
      Follow this request from the app to the answer. Say where it is checked, how
      its server knows about the other five, what you store to count them, and
      when that way of counting is wrong.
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
        answer: A bucket holds up to 100 tokens and gets one back every 0.6 seconds. Each request takes one. After a quiet minute it passes about 200 in one minute, 100 at once and 100 as they return. A counter for each minute is simpler, but lets 200 through in two seconds around the change of the minute.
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
    prompt: >-
      Follow the first refused request. Say how far it gets, what the app is told,
      and how you work out the time it must wait. Then say what the other
      thousands cost you.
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
    prompt: >-
      Follow the new number from support to the 30 servers. Say where it is
      written, where a server reads it on every request, and how long a server may
      go on using the old one.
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
      Suppose the limiter keeps a bucket of tokens for each key in Redis, a store
      all servers share. A request takes one token, the bucket refills over the
      minute, and an empty bucket means a refusal. For each request, a server
      reads the number of tokens, compares it, and writes the new number.


      A test sends 200 requests with one key in 20 ms, spread over all servers.
      The limit is 100, and 140 pass. Show what two servers read and write, in
      order, to let an extra request through. Then fix it, and say why no other
      request can get in between.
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
    title: Ten downloads, and no forecast
    minutes: 5
    prompt: >-
      Suppose each key has two buckets of tokens in Redis: 100 a minute for all
      its requests, and 10 a minute for downloads. A download needs a token from
      both. The code takes the token for the key first, and then the one for the
      download.


      A script asks for 100 downloads in half a second, and 10 pass. Then the
      customer's app asks for one forecast and is refused. Explain the refusal, and
      change the code so that it does not happen.
    points:
      - id: lost-tokens
        required: true
        text: Says where the key's tokens went.
        ask: Follow the eleventh download through both limits. What has it taken by the time it is refused?
        answer: It took one of the key's tokens, and then the download limit refused it. Ninety refused downloads used up ninety tokens, so the forecast found none.
      - id: all-or-none
        required: true
        text: Takes from every limit or from none, in one step.
        ask: A request must pass two limits. How do you make sure that a refusal by one takes nothing from the other?
        answer: One script reads both buckets, and takes a token from each only when each has one. Both buckets of a key are on the same Redis node, or one script could not reach them.
        concept: atomic-check-and-set
      - id: refusal-of-one-limit
        required: false
        text: A remembered refusal belongs to the limit that refused.
        answer: The servers remember that downloads are refused, not that the key is. The app's forecasts still pass.
        concept: per-node-caches
  - kind: deep-dive
    title: The limiter takes the API down
    minutes: 5
    prompt: >-
      Suppose every server asks Redis for the count before it answers a request.
      Now Redis hangs for ten minutes. Each request waits two seconds for it, and
      the whole API stops, even for customers who used almost nothing. What should
      a server do while Redis does not answer, and what does your choice cost?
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
  - kind: deep-dive
    title: The storm brings a million a second
    minutes: 5
    prompt: >-
      Suppose one Redis node holds the counts of all keys. A storm crosses the
      country, and every weather app asks at once. The API
      now gets 1,000,000 requests a second on 600 servers. One Redis node runs
      about 50,000 checks a second before they queue. How many nodes do you need,
      and how does a server know which one to ask? What happens to a single key
      that sends 30,000 requests a second?
    points:
      - id: spread-keys
        required: true
        text: Spreads the callers over many Redis nodes, with room to spare.
        ask: How many nodes do you need, and how does a server know which one to ask?
        answer: At half of what a node can do, 25,000 checks a second each, a million needs 40 nodes. A hash of the caller's name picks the node, so every server asks the same one, and all buckets of a caller are together.
        concept: sharding
      - id: one-key-stays
        required: true
        text: Says what more nodes do not fix, one very busy key.
        ask: One customer's script sends 30,000 requests a second with one key. Which nodes feel it, and what keeps it small?
        answer: Its bucket is on one node, so 40 nodes do not share that load. The servers remember the refusal and answer most of it themselves. With 600 servers, each may still ask once for each token that returns.
        concept: per-node-caches
      - id: lost-node
        required: false
        text: Keeps the loss of one node small.
        answer: One dead node holds a fortieth of the callers. Each server has a breaker for each node, so the other callers keep their exact limits.
        concept: dependency-failure
---

Each **API server** checks the caller before it does any work. The tokens are in
**Redis**, where all servers see them. The limits are in **Postgres**, and the
servers remember them for a minute.

```mermaid
flowchart LR
  Client --> LB[Load balancer]
  LB --> S[API servers, ×30:<br/>check, then work]
  S -->|take a token| R[(Redis: buckets, ×2)]
  S -.->|limit, kept 60 s| PG[(Postgres: limits)]
  T[Support tool] -->|new limit| PG
  T -.->|drop the old one| S
```

## A request that passes

The server reads the key from the `Authorization` header and finds its limit in
memory. At 50,000 requests a second, two Redis nodes share the keys. The server runs one script on the node that owns the key. The script adds
the tokens that came back since the last request, takes one and stores the rest.
The request goes on, and the answer says how many are left.

A download has two buckets, one for the key and one for its downloads. The
script takes from both, or from neither. A request without a key uses a bucket
for the address that the load balancer saw.

## A request that does not

The bucket is empty, and one token returns every 0.6 seconds. The server answers
`429` with `Retry-After: 1`, and remembers which limit refused. The next requests
under that limit get their no without a trip to Redis.

## A new limit

The support tool writes the exception and the name of the person who set it. Then
it tells every server to forget the key's old limit. A server that misses the
message uses the old one for up to 60 seconds.

## When Redis is down

A check waits 5 ms at most. After several failures in a row, a server stops asking.
This is called a circuit breaker. The server then uses a small bucket of its own, and lets one request try Redis again every few seconds.

## A million requests a second

Two Redis nodes are not enough now, so there are 40, each at about half of what it can
do. A hash of the caller picks the node. All buckets of one caller are on one
node, so the script still takes from all of them or from none. Each server has a
breaker for each node: when one dies, only its callers get the small local
bucket.

More nodes do not help with one busy key, whose bucket stays on one of them. The
servers' memory of refusals keeps that load small.

## Trade-offs

- A bucket needs a script and two numbers. A counter for each minute is one
  command, and may be enough if double the limit around the minute does no harm.
- Letting requests pass during an outage keeps customers working, and leaves the
  API open to the next loop. For a login or a payment, refuse instead.
- An address is a weak name for a caller. An office shares one, and an attacker
  has many. So the limit without a key is small, and real use needs a key.
- The memory of refusals is in each server, so a busy key still costs up to 30
  checks for each token that returns.
