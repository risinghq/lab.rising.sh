---
title: Chat
summary: Deliver a message in half a second, and lose none when servers, connections and Redis fail.
---

# Worked example: a chat app

## The problem

People write to one person or to a group. The message appears on the other phones by
itself. A phone that was off for a day gets everything it missed, in order.

- Scale: 1 billion messages a day, 5 million apps open at once, groups of up to 500 people.
- A closed app gets a push from the phone maker's service, as in
  [notifications](notifications.md), and then asks for what it missed.
- Out of scope: calls, pictures, search, and encryption between the phones.

Four questions change the design. Ask them, then state the answer you assume:

- **What does "sent" promise?** The message survives the loss of one server.
- **How fast is it?** An open app shows it within half a second.
- **Which order do people see?** The same order for everybody in one conversation. Two
  conversations need no common order.
- **How large is a group?** At most 500. A channel with a million readers is another
  problem.

## Functional requirements

- A person sends a message to a conversation.
- An open app shows new messages at once.
- An app that comes back gets what it missed.
- The sender sees how many people have read the message, and can look up who.

## Non-functional requirements

- A message that shows as sent is never lost.
- All members see the same order.
- Losing any one of our machines loses no message.

Arithmetic: 1 billion a day are 12,000 messages a second, and perhaps 40,000 at the peak. Each
open app keeps a connection to a server, so that the server can send it a message at any
moment. In the test for [another lesson](collaborative-editor.md), one server held 48,000 of them. At
50,000 a server, 5 million apps need 100 servers, and a few more for when one stops. The two people of a conversation are then
nearly always on two servers.

## Core entities

```mermaid
erDiagram
  CONVERSATION ||--o{ MESSAGE : "holds, by number"
  CONVERSATION ||--o{ MEMBER : "has"
  CONVERSATION {
    bigint id PK
    int last_number
  }
  MESSAGE {
    bigint conversation_id PK
    int number PK "1, 2, 3, no holes"
    uuid app_id "made by the app, unique"
    bigint sender
    string text
  }
  MEMBER {
    bigint conversation_id PK
    bigint person_id PK
    int read_to "the last number they read"
  }
```

- **Message:** its number gives the order: 1, 2, 3, with no holes. The clocks of the phones do not agree, so a time
  cannot. The app also gives each message a unique id, so a message sent twice is stored once.
- **Member:** one number says what they have read. Unread messages are a subtraction.

## API

- Over its open connection, a WebSocket, the app sends `{conversation, id, text}` and gets back the number of
  the message.
- The server sends new messages with their conversation and number, and how far others have
  read.
- `GET /conversations/{id}/messages?after=412` returns the next 100 messages.

## Design: save it, then say "sent"

Start with one server. Ines and Omar are both connected to it.

```mermaid
flowchart LR
  I[Ines] -->|1. message| S[Server]
  S -->|"2. next number, save"| PG[(Postgres)]
  S -->|3. sent, number 413| I
  S -->|4. message 413| O[Omar]
  classDef new fill:#dbeafe,stroke:#2563eb
  class S,PG new
```

1. The message goes over the connection that the app keeps open.
2. One transaction raises the conversation's counter and saves the message with that number.
3. Only then does the app show "sent".
4. The server passes the message on.

**Why an open connection?** If the apps asked for news instead, 5 million of them asking every
second would be 5 million requests a second, nearly all for nothing. See
[live delivery](../concepts/live-delivery.md).

**What breaks:** the only copy is on one disk. A broken machine then loses messages that showed as
sent.

**Fix:** Postgres answers once a second machine has the message too.

**Cost:** one network round trip for each message.

## Design: find the other servers

**What is missing:** one server holds 50,000 connections, and we need 100 servers. Ines is on
server 3, and Omar is on server 8. Server 3 has the message, and only server 8 can reach him.

```mermaid
flowchart LR
  I[Ines] --> S3[Server 3]
  S3 -->|1. save| PG[(Postgres)]
  S3 -->|2. publish| R[(Redis)]
  R --> S8[Server 8]
  S8 -->|3. message 413| O[Omar]
  classDef new fill:#dbeafe,stroke:#2563eb
  class R,S8 new
```

Redis can pass messages between servers. A server subscribes to a named channel, and gets
whatever another server publishes there. This is called pub/sub.

Use one channel for each conversation. Server 8 subscribes to Omar's conversations when his app
connects. Server 3 saves message 413 and publishes it to the channel of the conversation. It
does not need to know who listens, or where.

Redis keeps nothing, so a server that is away at that moment misses the message. That is fine:
it was saved first and is still in Postgres.

In our test at 5,000 messages a second, 99 of 100 were shown within half a second.

## Design: when the app is closed

**What is missing:** Omar closed his app. No server has a connection to him, and server 3 does not know
that, because it only publishes.

**Fix:** a separate program, the worker, looks at each new message after it is saved. The servers keep a
list of who is connected. If Omar is not on it, the worker asks the push service of his phone's maker to
show a note. When he opens the app, it fetches the messages.

**Cost:** the list can be a few seconds old. Then a note comes for a message that he has already seen.

## Design: split the messages by conversation

**What breaks:** the peak is 40,000 messages a second, and we do not expect one Postgres to store that many. We
tested only 5,000.

**Fix:** several databases, each with a share of the conversations. The conversation's id decides which
one. All messages of a conversation are then together, so its numbers and its history still come from
one place.

**Cost:** the list of a person's conversations is spread over all of them. It needs a table of its own,
split by person. [More on chat](../further/chat.md) shows it.

## Design: come back with a number

Omar's phone was off for a day. Its last message in this conversation is 412.

```mermaid
sequenceDiagram
  participant O as Omar's app
  participant S as Server 8
  participant P as Postgres
  O->>S: open the connection
  Note over O,S: new messages arrive from now on
  O->>S: what came after 412?
  S->>P: messages after 412
  P-->>S: 413, 414, 415
  S-->>O: 413, 414, 415
  S->>O: 415, sent by the live line as well
  Note over O: 415 is here already, shown once
```

1. The app opens the connection first. New messages arrive from now on.
2. It asks for everything after 412, a hundred at a time.
3. A message that comes twice has the same number, and is shown once.

The server keeps no list of what each phone has. When the app sees 415 after 413, it asks for 414.

An app with many conversations sends its last numbers together. The server answers with the
conversations that have something new.

> **A good place to stop the first time.** The app now sends, shows and catches up. Close the
> page and say it aloud, or try the first four questions of the [drill](../quizzes/chat.md). The deep dives below are for the bad days and the big groups, and each
> one stands alone.

## Deep dive: the last message has no next one

Server 8 loses its line to Redis for two seconds. Message 413 is published in that time. Then it
is quiet in the conversation.

```mermaid
sequenceDiagram
  participant S3 as Server 3
  participant R as Redis
  participant S8 as Server 8
  participant O as Omar's app
  Note over R,S8: the line is cut
  S3->>R: message 413
  Note over S8,O: nothing arrives, and nothing shows a gap
  S8->>R: the line is back
  S8->>O: the newest number is 413
  O->>S8: what came after 412?
  S8-->>O: 413
```

- **What breaks:** a gap shows when the next number arrives. After 413 no number arrives. Omar
  sees nothing until somebody writes again.
- **Fix:** when the line is back, the server reads the newest number of each conversation it
  serves, and tells its apps. An app that is behind asks.
- **Cost:** one read for each open conversation after a break.

We cut the line 14 times at 2,000 messages a second, with 48,000 apps open:

| After the line is back           | Apps left behind | Messages lost |
| -------------------------------- | ---------------- | ------------- |
| Wait for the next message        | about 3,800      | 0             |
| Tell the apps the newest numbers | 0                | 0             |

> **Common mistake:** stopping at "the numbers show the gap". A gap shows only when something comes
> after it.

## Deep dive: Redis is gone

Redis stops for some seconds. Two things must not happen: "sent" must not wait for it, and people
must not sit in silence.

- **What breaks:** the library that talks to Redis tries again silently. Our code never hears that
  the line was cut, and thinks that all is well.
- **Fix:** each server checks its own line. While Redis is away, it asks Postgres every three
  seconds for the newest numbers and tells its apps. An app that is behind asks for the rest.
- **Cost:** more reads in Postgres, and messages that are late:

| While Redis was away | Half of the messages came within | 99 of 100 within |
| -------------------- | -------------------------------- | ---------------- |
| Without the fix      | 4 s                              | 15.7 s           |
| With the fix         | 0.7 s                            | 3 s              |

## Deep dive: sent twice in a tunnel

Ines writes on a train. The message is saved, the tunnel begins, and the answer never comes. The app
sends it again.

- **What breaks:** the app cannot know whether the first try worked.
- **Fix:** the app makes the id before the first try. It is unique in the database, so the second
  try gets the number of the first.
- **And pass it on again.** The first server may have died after it saved the message and before it
  told anybody.

We killed a server 80 times under load. No message was lost, shown twice, or out of order.

## Deep dive: a server restarts for an update

Its 50,000 apps connect somewhere else.

- **What breaks:** they all connect and all ask what they missed, in the same second.
- **Fix:** the server closes its connections a few hundred at a time. Each app can then come back
  at once. In our test, 99 of 100 were back within 7 ms on the same machine. Over a mobile network,
  add the time to open a connection.
- **Cost:** an update takes a minute or two for each server.

## Deep dive: a server crashes

This time nobody closes the connections one by one.

- **What breaks:** 50,000 apps notice in the same moment.
- **Fix:** each app waits a short random time, and longer only after each failure.
- **Cost:** that wait is silence for the person.

We killed four of eight servers, with 24,000 apps on them:

| The apps wait | Half are back after | 99 of 100 after |
| ------------- | ------------------- | --------------- |
| Up to 0.1 s   | 0.6 s               | 1.4 s           |
| Up to 30 s    | 15 s                | 30 s            |

> **Common mistake:** spreading the apps over "up to 30 seconds" at once. The four servers that were
> left had no trouble with the short wait.

## Deep dive: read by everybody

A group has 500 members. One message is read by 499 phones, and each tells all the others. That is
250,000 small messages for one real one.

- **Fix:** collect them for two seconds. Save them in one write, and send one count. The names come from
  `read_to`, when the sender taps the count.
- **Cost:** the count is two seconds late.

| Receipts in groups of 500 | Postgres work for a message | Middle wait until a message is shown |
| ------------------------- | --------------------------- | ------------------------------------ |
| Each one at once          | 96 ms                       | 8.7 s                                |
| Collected for two seconds | 6 ms                        | 14 ms                                |

> **Common mistake:** counting only what goes over the connections. Each receipt is also a write, and
> the writes fill the database as well. The message itself costs Postgres half a millisecond.

## Deep dive: many people write in one group

The number of a message comes from a counter in the conversation's row.

- **What breaks:** each message locks the row for a moment, so a group has a limit. We measured
  about 700 messages a second in one group. More senders at once only waited longer.
- **Fix:** none is needed. No group of 500 people writes that fast.
- **Why not a sequence?** That is a counter which the database keeps by itself. It leaves a hole when
  a transaction fails, and an app would wait for a message that never existed.

## Other designs that work

- **Cassandra or ScyllaDB for the messages.** They split and copy by themselves. The number then
  needs another owner, such as one server for each conversation.
- **One owner for each conversation.** All its messages pass through one process, which gives the
  numbers from memory. When it dies, another one must take over, and never two at once.
- **Asking every few seconds.** It is enough for a support chat with a few thousand people.

## Say it in a minute

"Each app holds a WebSocket. A server saves the message with the next number of its conversation in
one transaction, then answers sent, then passes it on through Redis to the servers of the other
members. Redis may lose things. The apps see a gap in the numbers and ask, and after a break the
server tells the newest numbers, because a lost last message leaves no gap. An app that comes back
connects first and asks for everything after its last number. The app makes an id for each message,
so a second try is harmless. Servers close slowly for an update, and after a crash the apps wait a
random time. Read receipts are collected for two seconds. And the messages are split by
conversation."

Now close the page and say it yourself.

## Built and measured

We built the design, cut its connections, killed its servers and stopped Redis. The code, the
results and the guesses the numbers proved wrong are in the
[chat experiment](../../../../experiments/chat/).

## Go further

[More on chat](../further/chat.md) splits a billion messages a day over many machines, and saves
Redis from millions of subscriptions.
