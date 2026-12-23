---
title: Unique ids at scale
family: storage
summary: How twenty servers can each make short ids that never collide, without asking each other every time.
---

# Unique ids at scale

A URL shortener makes a 7-character code for each new link. Twenty servers make codes at once. Two of
them must never make the same code.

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
125 becomes `21`, and 3.5 trillion numbers fit in up to seven characters. The question becomes
how 20 servers share one counter.

## Give each server a block of numbers

Asking one counter for every number adds a call to each create. Instead, a server takes 1,000 numbers in
one call and uses them up by itself. This is called leasing a block. A Postgres sequence can hand them
out.

```mermaid
flowchart LR
  C[(Counter in Postgres)] -->|41,000 to 41,999| A[Server 1]
  C -->|42,000 to 42,999| B[Server 2]
```

- Blocks never overlap, because the counter moves on in one step.
- A server that crashes wastes the rest of its block. Losing 1,000 of 3.5 trillion
  codes does not matter.

> **A good place to stop the first time.** A counter, base62 and blocks give every server short codes
> that never meet. The next parts are each about one special wish.

## Codes people should not guess

Codes that count up let anyone visit every link, one after the other.

When the link must be a secret, use 22 random characters of base62, about 2^131 values. Nobody finds
one by guessing.

## Hide the order of the codes

When it is enough that nobody can count your links, shuffle the number before you write it. The shuffle must give
each number a different result, or two links would share a code. Take the numbers 0 to 99, multiply by 37
and keep the last two digits: 1, 2, 3 become 37, 74, 11. All 100 results are different, because 37 shares
no factor with 100.

This one is easy to see through. Real code encrypts the number with a secret key. Search for "Feistel
network" when you need to build one. And with a billion links, 1 guess in 3,500 still finds one.

## User-chosen aliases

An alias goes in the same column as generated codes. The primary key rejects a
duplicate, and the service answers 409.

A generated code can also meet an alias that someone chose earlier. The same
primary key catches it. The service takes the next number from its block and
inserts again.

## When servers cannot share a counter

Messages and events need ids too, and there may be too many for one counter. Then build the id from three
parts:

1. the time in milliseconds, such as 1,760,000,000,000
2. the number of the machine, such as 12
3. a counter that starts again each millisecond, such as 3

Twitter called this a Snowflake id. Ids made later are larger, but only roughly: the clocks of two
machines differ a little.

No two machines may have the same number. And a clock may not go back: if it is corrected by a second, the
machine must wait, or it makes the same ids again.

For short public codes it is too long, and it shows when the link was made.

## In the interview

Say how servers avoid the same code without asking each other. "Each server takes
a block of 1,000 numbers and turns them into codes of up to seven characters. A crash
loses the rest of a block, which is fine with 3.5 trillion codes. If the link is
the only protection, I use a long random code instead."
