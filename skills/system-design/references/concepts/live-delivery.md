---
title: Live delivery
family: writers
summary: Bring a message to people who are online now, on whichever server they are connected to, and to those who come back later.
---

# Live delivery

Ana writes to Ben, and Ben sees it within a second. A normal web request cannot
do that, because the server only speaks when it is asked. The server needs an
open line to Ben, and it must know where that line ends.

## Asking again and again

The simplest way is to ask every few seconds: "anything new?" This is called polling. With 10,000 people
who ask every 10 seconds, it is 1,000 requests a second and no further work. Often that is enough.

A million people make 100,000 requests a second that way, and most answers say "nothing new".

## Keep a line open

- **Server-sent events:** one response that stays open. Only the server speaks. It fits notices, scores and
  live counts.
- **WebSocket:** both sides speak at any time. It fits chat, editing and games.

A phone closes the line when the app goes to the background. Then only the push
service of its maker can reach it.

## Find the right server

A server can hold a million silent lines, but sending on them is work. Say that one server serves
50,000, so a million people need twenty. Ana is on server 3 and Ben on
server 8. Carla is in the same group, on server 5. So each conversation gets a channel, which is a
name that messages are sent to. Each server listens to the channels of the people it holds. This is
called pub/sub:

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


A server gets the message once and hands it to all its own people in that group. A person with 300
conversations costs up to 300 subscriptions each time they connect.

## Store first, then send

An open line can break at any moment, so never trust it with the only copy:

1. Store the message and give it the next number of its conversation.
2. Tell the sender that it is saved.
3. Send it over the open lines.

Ben's app knows the last number it has seen. When it reconnects, it asks for
everything after that number. If it holds 41 and gets 43, it sees the gap and
asks for 42.

> **A good place to stop the first time.** Store, number, send, and ask for what is missing. The rest is
> about harder cases.

## The other way: a list of who is where

Server 3 can also look up Ben's server and send the message there. It works well for two people. In a
large group it looks up every member for every message.

## Two harder cases

**The last message is lost.** A gap shows only when another message follows. So a server that lost
its line to the channel compares the newest numbers with the store as soon as
the line is back.

**The same message is sent twice.** Ana's app gets no answer and sends again. So the app gives each message
an id of its own. The server finds the id and does not store the message a second time.

## When a server goes away

A crash closes 50,000 lines at once. All 50,000 apps reconnect in the same
second, and each asks for its missed messages. So let the app wait a random time
first, longer after each failure.

A deploy is easier, because you choose the moment. The server closes a few hundred
lines at a time, and stops when none are left.

## A room with 500,000 viewers

Such a room fills many servers. On 50 servers with 10,000 of its viewers each, one message is 50 messages
between servers, and 500,000 over the open lines. The first number is small. The second one is the work.

## A room that is too busy to read

With 100,000 viewers, a chat can get 2,000 messages a second. Nobody can read
that. Sending them all costs 200 million deliveries a second. Send each viewer a
sample of about 10 a second, in a small bundle every half second. Show people
their own message at once.

## In the interview

Say where the message is stored before you say how it is sent. "The message has
a number in its conversation. The open line makes it fast, and the number makes
sure that nothing is missing after a break."
