---
title: Ways to count for a limit
family: counting
summary: Count requests by the minute, or let the count come back slowly (token bucket). The choice decides how many may come at once.
---

# Ways to count for a limit

One customer's script gets stuck in a loop, and everybody else's requests become slow. So an API gives each
customer a limit, such as 100 requests a minute. That sounds exact until you ask which minute.

## Fixed window: a counter for each minute

Keep one counter for each customer and each minute of the clock. Add one
for each request, and refuse when the number is over the limit.

It is cheap and easy. **What breaks** is the change of the minute. A script sends 100 requests at 10:00:59
and 100 more at 10:01:01. Each minute sees 100, so 200 pass within two seconds.

## Token bucket: a count that comes back slowly

Picture a bucket for each customer. It holds 100 tokens, and a request takes one. An empty bucket means a
refusal. New tokens drop in at a steady rate, here one every 0.6 seconds.

A script sends 5,000 requests a second. The first 100 pass. Then one passes every 0.6 seconds, which makes
200 in the first minute:

```mermaid
xychart-beta
  title "Token bucket: a burst of 100, then the refill rate"
  x-axis "Second" [0, 10, 20, 30, 40, 50, 60]
  y-axis "Requests allowed so far" 0 --> 220
  line [100, 117, 133, 150, 167, 183, 200]
```

Two numbers answer two questions:

- **The size of the bucket:** how many requests may come at once?
- **The rate:** how many may come in the long run?

To protect a weak service, make the bucket small and keep the rate.

## No clock has to run

Nobody adds the tokens one by one. Store how many were left and when. The next request works out the
rest:

```text
tokens   = min(size, tokens + (now - then) * rate)
allowed  = tokens >= 1
wait     = (1 - tokens) / rate        when refused
```

The wait is what you tell a refused customer in the `Retry-After` header.

## Which one to take

Take the counter for each minute when twice the limit for a moment harms nothing. Take the token bucket
when you want to choose how many may come at once.

**Two others that you will hear about:**

- **Sliding log.** Store the time of every request and count the last 60 seconds. It is exact, but the
  busiest script needs the most memory.
- **Sliding window counter.** Keep the counts of this minute and the last. Say there are 30 now, there
  were 80 before, and 15 seconds of this minute have passed. Then three quarters of the last minute still
  count: 30 + 80 × 0.75 = 90.

## In the interview

Say what each of the two numbers does. "The size of the bucket is the largest burst, and the
rate is what a client can keep up. With 100 tokens and 100 a minute, a client can send about 200 in
its first minute. If the service behind it is weak, I make the bucket smaller."
