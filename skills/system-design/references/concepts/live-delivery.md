---
title: Live delivery
family: writers
summary: Bring a message to people who are online now, on whichever server they are connected to, and to those who come back later.
---

# Live delivery

Ana writes to Ben, and Ben sees it within a second. A normal web request cannot
do that, because the server only speaks when it is asked. The server needs an
open line to Ben, and it must know where that line ends.

## Choose the line

| | How | Fits |
| --- | --- | --- |
| Polling | ask every few seconds | changes that may be some seconds old |
| Server-sent events | one open response, server to client | notices, scores, live counts |
| WebSocket | one open connection, both ways | chat, editing, games |

Polling is underrated. A million people who ask every 10 seconds make 100,000
requests a second, and most answers say "nothing new". With 10,000 people it is
1,000 requests a second and no further work.

A phone closes the line when the app goes to the background. Then only the push
service of its maker can reach it.

## Find the right server

A million open lines need several servers. Ana is on server 3 and Ben on
server 8. Two ways to get the message across:

```mermaid
flowchart LR
  A[Ana] --> S3[Server 3]
  S3 --> D[(Store the message)]
  S3 --> R[Channel of the conversation]
  R --> S8[Server 8]
  R --> S5[Server 5]
  S8 --> B[Ben]
  S5 --> C[Carla]
```

- **A list of who is where.** Server 3 looks up Ben's server and sends the
  message there. It works well for two people. In a large group it looks up every
  member for every message.
- **A channel for each conversation.** Each server subscribes to the channels of
  the people it holds. It works well for groups. A person with 300 conversations
  costs up to 300 subscriptions each time they connect.

With a channel, a server gets the message once and hands it to all its own
people in that group. A room with 500,000 viewers on 50 servers costs 50
messages between servers, and 500,000 over the open lines.

## Store first, then send

An open line can break at any moment, so never trust it with the only copy:

1. Store the message and give it the next number of its conversation.
2. Tell the sender that it is saved.
3. Send it over the open lines.

Ben's app knows the last number it has seen. When it reconnects, it asks for
everything after that number. If it holds 41 and gets 43, it sees the gap and
asks for 42.

A gap shows only when another message follows. If the last message of the
evening is lost between the servers, nobody sees a gap. So a server that lost
its line to the channel compares the newest numbers with the store as soon as
the line is back.

The number comes from the server, because phone clocks are wrong. The client adds
an id of its own to each message. When it sends again after a timeout, the
server finds the id and does not store the message twice. It does send it over
the open lines again, because the first try may have died before that step.

## When a server goes away

A deploy closes 20,000 lines at once. All 20,000 apps reconnect in the same
second, and each asks for its missed messages. Let the app wait a random time
first, longer after each failure. Let the server close its lines a few at a time
before it stops.

## A room that is too busy to read

With 100,000 viewers, a chat can get 2,000 messages a second. Nobody can read
that. Sending them all costs 200 million deliveries a second. Send each viewer a
sample of about 10 a second, in a small bundle every half second. Show people
their own message at once.

## In the interview

Say where the message is stored before you say how it is sent. "The message has
a number in its conversation. The open line makes it fast, and the number makes
sure that nothing is missing after a break."
