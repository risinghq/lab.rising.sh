---
title: Before the first lesson
summary: What happens when you open a link, one part at a time. It takes five minutes, and you need no programming.
---

# Before the first lesson

A city prints a poster with a short address, `sho.rt/x7Kp2qR`. You type it into
your phone, and the page of a concert opens. That takes less than a second. This
page follows that second.

## A server answers you

Your phone cannot know where `sho.rt/x7Kp2qR` leads. So it asks a **server**: a
computer that waits for questions and answers them.

```mermaid
flowchart LR
  P[Your phone] -->|"Where is x7Kp2qR?"| S[Server]
  S -->|"To the concert"| P
```

The question is called a **request**. This answer is a **redirect**: it sends
your phone on to another address.

A request that reads something is a `GET`. When the city makes a new link, its
request is a `POST`. Each answer starts with a number. You may know `404`, which
means "there is no such thing". `302` means "go to this other address".

## A database remembers

The server must know that `x7Kp2qR` means the concert page. If it kept that only
in its own memory, one restart would lose it. So it writes each link down in a
**database**, a program that keeps data on disk.

```mermaid
flowchart LR
  P[Your phone] --> S[Server]
  S -->|"Find x7Kp2qR"| D[(Database)]
```

A database can keep its data as tables, like a sheet with rows and columns. One
row holds one link: its code and the long address. The lessons use a database
called **Postgres**.

## A cache saves the database from repeating itself

The concert is popular. Ten thousand people open the same link, and the database
finds the same row ten thousand times.

So the server keeps a copy of the answer in a **cache**. A cache holds its data in
memory, which is much faster than disk. The server asks the cache first. It asks
the database only when the cache does not have the answer.

```mermaid
flowchart LR
  P[Your phone] --> S[Server]
  S -->|"1. Ask here first"| C[(Cache)]
  S -.->|"2. Only if it is not there"| D[(Database)]
```

The lessons use a cache called **Redis**. A copy has a price: when the original
changes, the copy is old. Most lessons decide how old a copy may be.

## Many servers share the work

One server can answer only so many requests a second. So a big service runs many
servers that all do the same job. A **load balancer** stands in front of them and
gives each request to one that is free.

```mermaid
flowchart LR
  P[Many phones] --> B[Load balancer]
  B --> S1[Server 1]
  B --> S2[Server 2]
  B --> S3[Server 3]
  S1 --> D[(Database)]
  S2 --> D
  S3 --> D
```

Now a new kind of problem appears. If two servers make a link at the same moment,
they might choose the same code. The first lesson shows how to prevent that.

## Every part stops one day

A machine breaks, or a cable is cut. Then the other parts need a plan:

- If one server stops, the load balancer uses the others.
- If the cache stops, the server can still ask the database. Now the database gets
  every request, and it may be too much.
- If the database stops, no new link can be made. Links that are in the cache still
  open.

**System design** is these choices: which parts a service needs, how they talk, and
what people notice when one of them stops. Each choice has a price, and there is
often more than one good answer.

## How to read the lessons

A lesson works one design from the beginning to the end. In your first one:

- Read **the problem**, the **requirements** and the first two **designs**. That is
  enough to follow the idea.
- The parts called **deep dive** are what an experienced engineer is asked. Come back
  to them later.
- A word with a dotted line under it opens its meaning.
