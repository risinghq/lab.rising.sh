---
title: Your first design
summary: Design a small service from an empty page, in the order an interview uses. It takes ten minutes, and you need no programming.
---

# Your first design

A city wants short links for its posters. Somebody asks you: "How would you build
it?" This page answers in seven small steps. Every lesson in the lab uses the same
order, with harder problems.

If the words server, database and cache are new to you, read
[what happens when you open a link](start.md) first.

## 1. Say what people can do

Write it as short sentences. Each one names a person and an action:

- The city gives a long address and gets a short one.
- A visitor opens the short address and lands on the long one.

These are the **functional requirements**. Leave out what nobody asked for, such as
counting the visitors, and say that you left it out.

## 2. Say how well it must work

These are the **non-functional requirements**. Use a number wherever you can:

- Two links never get the same code.
- A link opens in less than a tenth of a second.
- The service holds 1 billion links. People open 100 million a day, and make 1
  million new ones.

## 3. Turn the numbers into work for each second

A day has 86,400 seconds.

- 100 million opens ÷ 86,400 is about 1,160 opens a second.
- 1 million new links ÷ 86,400 is about 12 a second.

So the service opens links a hundred times more often than it makes them. Opening
is the part to make fast. The arithmetic told you where to look.

## 4. Name what you keep, and the requests

The service keeps one kind of thing, a **link**: its code and its long address. The
code is the **primary key**. That is the column that finds one row, and no two rows
may share it.

Two requests are enough. Together they are the service's **API**, the list of
requests it accepts:

| Request | Who sends it | Answer |
| --- | --- | --- |
| Make a link for this long address | The city | The new code |
| Open this code | A visitor | "Go to this long address" |

## 5. Draw the smallest thing that works

```mermaid
flowchart LR
  C[City] -->|make a link| S[Server]
  V[Visitor] -->|open a code| S
  S --> D[(Database: links)]
```

Follow each request with your finger. The city's request reaches the server, and
the server writes a row. The visitor's request reaches the server, the server finds
the row, and the visitor is sent on. Both requirements work, so this is already a
design.

## 6. Ask what breaks

Now look for the first thing that goes wrong, and fix only that.

**Two servers choose the same code.** On an average second, one server could do all the
work. But a server can stop, and one famous poster can bring fifty times the usual
visitors at once. So you run twenty. Two of them might pick the same code at the same moment. Give each server its own
numbers: the first gets 1 to 1,000, the second 1,001 to 2,000. A server makes its
codes from its own numbers, so two servers never make the same one. When it has used
them all, it asks for the next thousand.

**The database finds the same row again and again.** A popular link is opened thousands
of times. Put a cache in front of the database, and about three opens in four find their
answer there. The others are for links that few people open, and they still reach the
database.

```mermaid
flowchart LR
  V[Visitors] --> B[Load balancer]
  B --> S[20 servers]
  S -->|"1. ask first"| R[(Cache)]
  S -.->|"2. only if it is not there"| D[(Database: links)]
```

Each fix has a price. With blocks of numbers, a server that crashes loses the rest
of its block. With a cache, there is one more part that can stop. Say the price too:
an interviewer wants to hear that you know it.

## 7. Say it in half a minute

"People open links a hundred times more often than they make them, so I make opening
fast. A database keeps one row for each link. Twenty servers each take a block of
numbers, so two of them never make the same code. An open asks the cache first and
the database second."

**Try it.** Close this page and say it in your own words, with the drawing. If you
can, you are ready for the first lesson. If a part is missing, read that step again.

## How to read a lesson

The first lesson works on this same service, at the level of an interview.

- Read from the start to the line that says you can stop there. The parts after it,
  called **deep dive**, are what an experienced engineer is asked. Come back to
  them later.
- A word with a dotted line under it opens its meaning.
- You will not follow everything the first time. That is normal: go on to the next
  part.
