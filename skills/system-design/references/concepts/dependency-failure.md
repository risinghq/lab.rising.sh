---
title: When a dependency fails
family: load
summary: Fail fast, choose fail open or fail closed, and make the outage rarer. A complete answer has all three.
---

# When a dependency fails

A limiter adds a dependency to every request. When its store stops
answering, the question is not whether limits still apply; it is whether the
API still answers.

## What breaks first: the wait

The network to the store drops every packet. Nothing refuses the connection, so
a server learns nothing until its client library gives up, often after several
seconds. At 50,000 requests a second, one second of waiting keeps 50,000
requests open. The servers run out of connections, and customers who never came
near a limit get errors. The limiter has become the outage.

## 1. Fail fast

Give the call a timeout inside the latency budget: the check may add 5 ms, so
time out at 5 ms. Then add a circuit breaker. After enough timeouts it stops
calling the store, so requests skip even those 5 ms.

```mermaid
stateDiagram-v2
  [*] --> Closed
  Closed --> Open: calls time out
  Open --> HalfOpen: after a pause
  HalfOpen --> Closed: test call works
  HalfOpen --> Open: test call fails
```

While the breaker is open, no request calls the store. Each one uses the
fallback below.

## 2. Fail open or fail closed

With the store gone, each server decides alone.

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

Fail fast and fail open keep the API up during an outage. A replica or
standby that takes over when the primary stays down makes the outage itself
shorter. It is easy to forget this third part.

## Keep one failure from spreading

Give each dependency its own small pool of open calls. This is called a bulkhead.
When mail is slow, its pool fills and mail calls fail at once. Text messages and
push keep their own pools and go on.

A lost cache needs a limit too. Every read then goes to the database at once, so
let only a few requests rebuild an entry, and let the others wait or get an older
answer.

## Alert

An open breaker is an incident even when users notice nothing. Alert on it,
or the fallback quietly becomes the system.

## In the interview

Say what users get while the dependency is down, and how you find out. "If Redis
does not answer in 5 ms, the server uses a local limit. After repeated failures
the breaker opens and we stop asking. An open breaker sends an alert."
