---
title: A copy in every server
family: reads
summary: Keep small, busy values in the memory of each server. Learn how a change reaches every copy, and why you multiply by the number of servers.
---

# A copy in every server

A service on 30 servers reads a small value on every request, such as the rate limit
of a customer. At 50,000 requests a second, that is 50,000 reads of the same few rows. So each server
keeps a copy in its own memory. This is called a per-node cache.

Two questions follow. How does a change reach every copy? And how many reads are left?

## One shared cache, or a copy in each server

Use one shared cache when the values do not fit in the memory of a server, or when
all servers must see a change at once. Keep a copy in each server when the values
are few, are read often and may be some seconds old.

## How a change reaches every copy

Support lowers a customer's limit, and 30 servers still hold the old one.

**First, let each copy end.** A copy lives 60 seconds, and then the server reads the value again. This
lifetime is called a TTL. It is simple, but the change takes up to a minute.

**Then, send a message.** When a value changes, every server gets a message with its name and drops its
copy. This is called invalidation.

```mermaid
flowchart LR
  A[Admin service] -->|1. new limit| D[(Database)]
  A -->|2. name of the key| C[Channel]
  C -->|3. drop the copy| G[30 servers]
  G -.->|4. read again| D
```

**Keep both.** A message is lost when a server is not connected at that moment. Without the lifetime,
that server would keep the old value until it restarts. So the message makes a change fast, and the
lifetime repairs a lost message.

## Multiply by the number of servers

A cache in each of 20 servers does its work 20 times. Say that a copy lives 5 seconds. One server then
reads the value once in 5 seconds, and all twenty together read it 4 times a second.

We made this mistake ourselves. In the [rate limiter](../lessons/rate-limiter.md), a customer over the
limit must wait 0.6 seconds for the next try. Each server remembers that and does not ask Redis before.
We wrote "so this customer costs 1.7 calls a second", which is one call for each 0.6 seconds. Then we
measured 51, because each of the 30 servers asked for itself.

The cache was still worth it. Without it, the customer cost 5,000 calls a second. Only our number was
wrong.

Do the same with everything that each server has for itself: a cache, a counter, or a pool of
connections.

## In the interview

Multiply by the number of servers before you give a number. "Each of my 30 servers
keeps its own copy, so the store sees up to 30 reads each time the key expires,
not one. Changes arrive as messages, and the TTL covers a message that gets lost."
