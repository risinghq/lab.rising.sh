---
title: Design a chat
summary: Messages stored and numbered first, then passed from server to server, with the numbers showing what got lost on the way.
source: ../../skills/system-design/references/questions/chat.md
started: 2026-12-14
status: building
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
