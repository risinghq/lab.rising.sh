---
title: Unique ids at scale
family: storage
summary: How many servers hand out short ids that never collide, without a lock on every request.
---

# Unique ids at scale

A URL shortener makes a 7-character code for each new link. Twenty copies of
the URL service make codes at once. Two copies must never make the same code.

## Why random codes collide

Base62 gives 62^7, about 3.5 trillion codes. Random picks collide sooner than
that number suggests. By the birthday rule, the first collision is likely near
the square root of the space: about 1.9 million codes. At a billion links, about
1 new code in 3,500 meets an old one. That design still works: the primary key
refuses the copy, and the service tries another code. A counter avoids the retry.

## A counter, written in base62

A counter never repeats. Write each number in base62 and it becomes a code:
125 becomes `21`, and 3.5 trillion fits in 7 characters. The question becomes
how 20 copies share one counter.

```mermaid
flowchart LR
  C[(Durable allocator)] -->|41,000 to 41,999| A[URL service copy 1]
  C -->|42,000 to 42,999| B[URL service copy 2]
```

## Lease blocks, not single values

Asking a central counter for every id puts a network call and a lock on every
create. Instead, each copy leases a block of 1,000 values with one atomic
increment of 1,000 on the allocator (a Postgres sequence, a Redis `INCRBY`, or
a row updated in one transaction). It then encodes its block locally.

- Blocks never overlap, because the allocator's increment is atomic.
- A crashed copy wastes the rest of its block. Losing 1,000 of 3.5 trillion
  codes does not matter.
- At 12 creates a second, the allocator sees one call every 80 seconds or so.

## Ids without any coordination

A Snowflake-style id packs a timestamp, a machine number and a per-machine
sequence into 64 bits. No call is needed, as long as each machine number is
unique and clocks do not run backwards. It suits event ids. For short public
codes it is too long, and it leaks creation time.

## Codes people should not guess

Sequential codes let anyone walk every link. When that matters, run the number
through a reversible shuffle (a keyed permutation such as a Feistel network)
before encoding. The codes stay unique and stop being in order.

This hides the order, not the links. With a billion links, 1 guess in 3,500 still
finds one. When the link itself is the lock, use 22 random characters of base62,
about 2^131 values.

## User-chosen aliases

An alias goes in the same column as generated codes. The primary key rejects a
duplicate, and the service answers 409.

A generated code can also meet an alias that someone chose earlier. The same
primary key catches it. The service takes the next number from its block and
inserts again. Nobody checks first: a lookup before the insert leaves a gap in
which another server can take the code.

## In the interview

Say how servers avoid the same code without asking each other. "Each server takes
a block of 1,000 numbers and turns them into codes of seven characters. A crash
loses the rest of a block, which is fine with 3.5 trillion codes. If the link is
the only lock, I use a long random code instead."
