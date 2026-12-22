---
title: Token bucket and window counters
family: counting
summary: How a limiter counts requests, and why the choice decides what a burst can do.
---

# Token bucket and window counters

A limit such as "100 requests a minute" sounds exact until you ask which
minute. Each counting scheme answers that question differently, and the
answer decides how many requests a client can push through in a short burst.

## Fixed window

Keep one counter for each key and clock minute, such as `rl:sk_42:10:00`. Add one
for each request and refuse when the number is over the limit. Let the counter
expire a little after its minute ends.

It costs one integer per key and one increment per request. Its flaw is the
edge: a client sends 100 requests at 10:00:59 and 100 more at 10:01:01. Each
minute sees 100, so all 200 pass within two seconds, twice the limit.

```mermaid
xychart-beta
  title "Fixed window: 200 requests pass in 2 seconds"
  x-axis "Second" [55, 56, 57, 58, 59, 60, 61, 62, 63, 64]
  y-axis "Requests allowed" 0 --> 110
  bar [0, 0, 0, 0, 100, 0, 100, 0, 0, 0]
```

## Sliding log

Store a timestamp per request and count those in the last 60 seconds. It is
exact, but memory grows with traffic: the runaway client, the one the limiter
exists for, costs the most.

## Sliding window counter

Keep this minute's and last minute's counts and weight the previous one by
how much of it still overlaps the window. Two integers per key, close to
exact. A good default when the limit is stated per window.

Say there were 80 requests last minute and 30 in this one, and 15 seconds have
passed. Three quarters of the last minute still count: 30 + 80 × 0.75 = 90.

## Token bucket

Picture a bucket of tokens for each key. It holds at most `capacity` tokens, and
`rate` new ones drop in each second. A request takes one token; an empty bucket
refuses. Nothing has to run every second. Store the number of tokens and the time
of the last change, and work out the new tokens when the next request comes.

```text
tokens   = min(capacity, tokens + (now - updated) * rate)
allowed  = tokens >= 1
retry in = (1 - tokens) / rate        when refused
```

The two parameters separate two questions a plan answers: how big a burst is
fine (capacity), and what sustained rate is fine (rate). The retry time falls
out of the formula, which is what `Retry-After` needs.

Worked example, Free plan, capacity 100, rate 100/60 ≈ 1.67 a second. A
script sends 5,000 requests a second. The first 100 pass, then one every 0.6
seconds. Over the first 60 seconds that is 100 + 60 × 1.67 = 200 requests,
which the experiment measured as 199.

```mermaid
xychart-beta
  title "Token bucket: a burst of 100, then the refill rate"
  x-axis "Second" [0, 10, 20, 30, 40, 50, 60]
  y-axis "Requests allowed, cumulative" 0 --> 220
  line [100, 117, 133, 150, 167, 183, 200]
```

## Choosing

| Scheme | State per key | Burst at the edge | Gives a retry time |
| --- | --- | --- | --- |
| Fixed window | 1 integer | up to 2× the limit | seconds left in the window |
| Sliding log | 1 timestamp per request | none | from the oldest entry |
| Sliding window counter | 2 integers | small | approximate |
| Token bucket | 2 numbers | capacity, by design | exact |

Pick the fixed window when simplicity wins and a 2× burst at the edge harms
nothing. Pick the token bucket when you want to choose the size of the burst. To
protect a weak backend, set the capacity well below the limit of a minute. It also
fits when plans need a burst size separate from their rate.

## In the interview

Say what each of the two numbers does. "The capacity is the largest burst, and the
rate is what a client can keep up. With 100 of each, a client can send about 200 in
its first minute. If the backend is weak, I make the capacity smaller."
