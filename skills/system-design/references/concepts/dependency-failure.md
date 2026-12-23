---
title: When a dependency fails
family: load
lesson: rate-limiter
summary: A store or service you call stops answering. Stop waiting for it, decide what users get meanwhile, and make the outage shorter.
---

# When a dependency fails

Your shop sends a mail after each order, through another company. One day that company
needs 20 seconds to answer. The order is saved, and the customer still looks at an empty
page, because your server waits for the mail. A small part has stopped the important one.

Everything your service calls is a dependency: a cache, a database, a mail company. For each
one, ask what users get when it stops.

## What breaks first: the wait

An error comes back at once, and you can handle it. Silence is worse. Your code waits
until its library gives up, often after many seconds.

Take an API that asks Redis on every request whether the caller is over a limit. Redis goes
silent. At 50,000 requests a second, one second of waiting keeps 50,000 requests open. The
servers run out of connections, and every customer gets errors. The limiter was there to
protect the API, and now it has stopped it.

## 1. Fail fast

**Give every call a timeout.** Start from what the user can wait. Here a request takes 50 ms
and the check may add a tenth, so it gets 5 ms. Then compare that with the normal speed of
the call. Redis answers 99 of 100 checks in under 2 ms, so 5 ms rarely cuts off a good one.
If the normal calls came close to 5 ms, the timeout itself would cause failures.

**Then stop asking.** With only a timeout, each request still loses 5 ms, for as long as
Redis is away. After many failures in a row, a circuit breaker skips the call. From time to
time it lets one request try, and it goes back to normal when that one gets an answer.

```mermaid
stateDiagram-v2
  state "Closed: call it" as Closed
  state "Open: do not call it" as Open
  state "Half-open: one request tries" as HalfOpen
  [*] --> Closed
  Closed --> Open: many failures
  Open --> HalfOpen: after a pause
  HalfOpen --> Closed: it answers
  HalfOpen --> Open: still nothing
```

## 2. Decide what users get meanwhile

Sometimes you have something to give: an older copy, a page without the broken part, or
"your mail comes later". When the dependency is a check, there are two ways. Let everyone
through, which is called failing open. Or refuse everyone, which is failing closed.

For the limiter, each server now decides alone. N is the number of servers:

| Choice | Users see | Risk |
| --- | --- | --- |
| Fail closed: refuse all | the API down | a limiter outage becomes an API outage |
| Fail open: allow all | the API up | no limit applies until the store returns |
| Fail open, with limit / N on each server | the API up | a key that lands mostly on one server is refused early |
| Fail open, with the full limit on each server | the API up | a key that lands on all N servers gets N times its limit |

Ask how the load balancer works before you choose between the last two. The
share of limit / N needs one that spreads each request. If it spreads
connections, a client with one open connection stays on one server. In our
[rate limiter build](../lessons/rate-limiter.md) with 30 servers, such a client
sent half of its limit and 88% of its requests were refused.

For a rate limiter, fail open to a local limit: the limiter exists to protect
the API, so it must not take it down. A sensitive endpoint, such as login
attempts, may fail closed instead. Say which, and why.

## 3. Make the outage rarer and shorter

The first two keep your service up while the dependency is down. Also make it come back
sooner: run a copy that takes over when the first machine stays silent. It is easy to
forget this third part.

## Keep one failure from spreading

Give each dependency its own small pool of open calls. This is called a bulkhead.
When mail is slow, its pool fills and mail calls fail at once. Text messages and
push keep their own pools and go on.

A lost cache needs a limit too. Every read then goes to the database at once, so
let only a few requests rebuild an entry, and let the others wait or get an older
answer.

## Alert

Users may notice nothing while a breaker is open. So let it send an alert, or nobody
repairs the dependency.

## In the interview

Say what users get while the dependency is down, and how you find out. "If Redis
does not answer in 5 ms, the server uses a local limit. After repeated failures
the breaker opens and we stop asking. An open breaker sends an alert."
