---
title: Design a chat
summary: Messages stored and numbered first, then passed from server to server, with the numbers showing what got lost on the way.
source: https://lab.rising.sh/practice/chat/
started: 2026-12-14
question: chat
status: done
lesson: A number shows a hole only when something comes after it, so whoever lost the line must ask for the newest number.
---

## Brief

Our own interview question asks for a chat. People write to each other, alone
or in groups of up to 500. A message appears at once on every open phone, and a
phone that was off shows everything it missed.

The scale is 5 million open apps, a billion messages a day and 40,000 messages a
second in the evening. A message must reach an open app in under 500 ms for 99
of 100, and a message that shows as sent must never be lost.

The question and its concept page gave their figures as estimates, and described
what happens in a failure without trying it. This experiment builds the design
and checks both.

## Design

- Postgres stores each message before anybody else sees it. The same statement
  raises the conversation's counter, so the numbers have no gaps.
- The app makes an id for each message. A second try with the same id gets the
  number of the first one.
- Each app keeps one WebSocket open. The server that stored a message passes it
  through Redis to the servers that hold the other members.
- Two ways to find those servers are built: a Redis channel for each
  conversation, and a list in Redis of who is connected where.
- Redis may lose a message. The app sees a gap in the numbers and asks for the
  missing part.
- When a server's connection to Redis breaks and returns, the server tells its
  apps the newest numbers. Otherwise a lost last message leaves no gap to see.
- Read receipts are collected for a moment and stored and sent together.

## Build

`src/` is the service:

- `schema.sql` and `messages.ts`: the tables, and everything that asks Postgres.
- `protocol.ts`: what the app and the server send to each other.
- `passing.ts`: the two ways through Redis to the other servers.
- `newest.ts`: the last number of each conversation, for apps that come back.
- `receipts.ts`: read receipts, collected and sent together.
- `server.ts` and `run-server.ts`: the process that holds the connections.
- `timeline.ts` and `phone.ts`: the app's side. It puts messages in order, sees
  gaps, and tries again.

`bun run measure` starts a Postgres and a Redis of its own, creates 100,000
people with their conversations, runs every load in `bench/`, and writes
`results.json` and the charts. It needs Linux, Postgres 18 and Redis.

```sh
cd experiments/chat
bun run measure
```

The [lesson](../../skills/system-design/references/lessons/chat.md) goes
through the design step by step, with diagrams.

## Measurements

The runs used a 24-core server (AMD EPYC 7B13), twice. The servers, Postgres and
Redis are real. The phones are programs with real WebSocket connections.

The question asks for 40,000 messages a second over 100 servers. That is 400 for
each server, and we tried up to 10,000 on one machine. It kept up with 5,000 a
second: half of the messages were shown within about 5 ms, and 99 of 100 within
half a second. At 10,000 it fell behind.

| Claim in our first text | Measured |
| --- | --- |
| A channel for each conversation finds the right servers. | **Yes, at a price.** Each open app costs 4.2 KB in Redis, and a server of 50,000 apps holds millions of subscriptions. |
| A list of who is where works too. | **Yes, and it has the opposite price.** 70 bytes an app, but a message to 500 people costs Redis 14 times the work. |
| Redis may lose a message, and the numbers show it. | **Only if another message follows.** After 14 breaks, about 3,800 of 48,000 apps were behind and did not know. |
| A second try gets the first number and is not stored twice. | **Yes, and it must be passed on again.** The first server may have died before it told anybody. |
| After a crash, each app waits up to 30 seconds. | **Too long.** The other servers took 24,000 apps in 1.4 seconds. |
| While Redis is gone, the apps ask every few seconds. | **Better from the server.** It notices the break by itself and tells its apps the newest numbers. |
| The last numbers belong in a cache. | **Not needed here.** Postgres answered 24,000 returning apps in 1.4 seconds. |
| Read receipts are collected to send less. | **Yes, and to write less.** In groups of 500 they took Postgres about 200 times the work of the message itself. |

### Two ways to find the other phones

| | A channel for each conversation | A list of who is where |
| --- | --- | --- |
| Redis work, message between two | 23 µs | 35 µs |
| Redis work, group of 20 | 33 µs | 85 µs |
| Redis work, group of 500 | 56 µs | 800 µs |
| Redis memory for an open app | 4.2 KB | 70 bytes |

![Work in Redis for one message: a channel costs about the same for 2 and for 500 people, a list of who is where costs many times more for 500](charts/redis-work.svg)

The table is the middle of the two runs, and the chart shows the first one. With
many small conversations the list is cheaper to keep. With many large groups the
channels are cheaper.

### The last message before a break is the one that is missed

We cut the line between the servers and Redis 14 times at 2,000 messages a
second, with 48,000 apps open. The two runs gave:

| When the line is back | Apps that stayed behind | Messages lost |
| --- | --- | --- |
| The apps wait for the next message | 3,653 and 3,937 | 0 |
| The server tells them the newest numbers | 0 | 0 |

If Redis stays away, the same idea keeps the chat alive. The server tells its
apps the newest numbers every three seconds. Half of the messages were then
shown within 0.4 to 0.7 seconds, and 99 of 100 within about 3 seconds. Without
it, half of them took 3 to 4 seconds, and the slowest 1% took 15. Postgres paid
for it with 2.5 cores, where it had used 0.2.

### Killed servers lose nothing

We killed a server 80 times under load. No message was lost, shown twice, or
shown out of order.

### One group has a limit

Each message waits for the row of its conversation. A single group of 500 took
600 to 750 messages a second. With 8 senders at once the middle wait was about
10 ms. With 32 it was 33 ms, for the same number of messages. Many conversations
together took 15,000 to 20,000 a second.

### The random wait is paid by people

We ended four of eight servers, which held 24,000 apps.

| How a server ends | Apps are back after, middle | Slowest 1% |
| --- | --- | --- |
| It is killed, and apps wait up to 0.1 s | 0.6 s | 1.4 s |
| It is killed, and apps wait up to 5 s | 2.6 s | 5 s |
| It is killed, and apps wait up to 30 s | 15 s | 30 s |
| It closes 500 apps a second | 2 ms | 7 ms |

### Receipts can stop the messages

| Receipts in groups of 500 | Postgres work for a message | Middle wait until shown |
| --- | --- | --- |
| Each one at once | 96 ms | 8.7 s |
| Collected for two seconds | 6 ms | 14 ms |

### What these numbers do not show

- One machine held everything. 5 million open apps and a hundred servers are
  arithmetic from here.
- Splitting the messages over many databases is not built.
- The table of old messages was small and in memory. After a year it is more
  than 100 TB.
- Phones lose their network in stranger ways than a closed connection.

## Comparison

There was no outside grading of this design. We compare the build with what our
own question, drill and concept page said before it.

The order "store, answer, pass on" was right, and so were the numbers in each
conversation. The text trusted the numbers too much. A gap can only be seen from
its far side, and the last message has none. It also made people wait up to 30
seconds to protect servers that did not need it. The last fault was in the
counting: we had counted the receipts on the wire and forgotten that each one is
also a write.

## Lesson

A number shows a hole only when something comes after it. When a line was
broken, whoever lost it must ask for the newest number, even if nothing looks
wrong.
