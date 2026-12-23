---
title: Unique ids at scale
family: storage
summary: How many servers hand out short ids that never collide, without a lock on every request.
---

# Unique ids at scale

A URL shortener makes a 7-character code for each new link. Twenty copies of
the URL service make codes at once. Two copies must never make the same code.

## Why random codes collide

The simplest way is to pick seven random letters and digits. There are 62 of them, so
62^7 codes are possible, about 3.5 trillion.

Two picks still meet sooner than that number suggests. Each new code can match any code
before it, so the chances add up. It is like birthdays: among 23 people, two probably
share one, although a year has 365 days. Here the first match is likely after about
2 million codes.

That design still works. The primary key refuses the second one, and the service tries
another code. At a billion links, about 1 new code in 3,500 needs that. A counter avoids
the retry.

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
increment of 1,000 on the allocator (a Postgres sequence, a counter in Redis, or
a row updated in one transaction). It then encodes its block locally.

- Blocks never overlap, because the allocator's increment is atomic.
- A crashed copy wastes the rest of its block. Losing 1,000 of 3.5 trillion
  codes does not matter.
- At 12 creates a second, the allocator sees one call every 80 seconds or so.

## Ids without any coordination

Sometimes even one call for each block is too much, or the machines cannot reach each
other. Then build the id from three parts: the time, the machine's number, and a counter
that starts again each millisecond. Twitter called this a Snowflake id. It fits in 64 bits,
and ids made later are larger.

It depends on two things. No two machines may share a number. And a clock may not go back:
if it is corrected by a second, the machine uses the same times again and can make the same
ids again. It must then wait until the clock has passed the last time it used.

It suits messages and events. For short public codes it is too long, and it shows when the
link was made.

## Codes people should not guess

Codes that count up let anyone visit every link, one after the other. When that matters,
shuffle the number before you write it. The shuffle must give each number a different
result, or two links would share a code.

Multiplying does it, in a small example with the numbers 0 to 99. Multiply by 37 and keep
the last two digits: 1, 2, 3 become 37, 74, 11. All 100 results are different, because 37
shares no factor with 100. This one is easy to see through. Real code
encrypts the number with a secret key, using a method made for small numbers. Search for
"Feistel network" when you need to build one.

This hides the order, not the links. With a billion links, 1 guess in 3,500 still
finds one. When the link must be a secret, use 22 random characters of base62,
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
