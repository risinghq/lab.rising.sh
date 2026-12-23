---
title: Live stream chat
summary: Carry one stream's chat to 200,000 viewers, send each a bundle and a sample, remove a message everywhere, and survive viewers on slow phones.
---

# Worked example: the chat of a live stream

## The problem

Design the chat beside a live video stream. 200,000 people watch one stream,
and anyone can write. A moderator can remove a line, and it must disappear from
every screen. Some viewers are on a weak phone connection.

- Scale: 200,000 viewers, 1,500 lines a second at the peak, about 100 bytes a
  line. A line shows on screens within a second or two.
- Out of scope: the video, private messages, and keeping the chat after the
  stream ends.

Four questions change the design. Ask them, then state the answer you assume:

- **Does every viewer need every line?** No. Nobody reads 1,500 lines a second.
  A viewer needs a chat that moves, their own lines and every removal.
- **How late may a line be?** A second or two. That leaves room to bundle.
- **Must a removal reach everyone?** Yes. A screen that misses one keeps the
  insult.
- **What happens to a viewer who stops reading?** The server must not wait for
  them or hold their lines without end.

## Functional requirements

- Viewers see the chat of the stream as it happens.
- A viewer writes a line and sees it.
- A moderator removes a line from every screen.

## Non-functional requirements

- A line shows on screens within a second or two.
- A slow viewer does not slow the others or grow the server without end.
- A removed line disappears from every screen.

Arithmetic: every viewer getting every line is 1,500 × 200,000 = 300 million
deliveries a second. A line takes about 116 bytes on the wire, so that is 174 KB a second for each
viewer and 35 GB a second in all. We assume 50,000 connections on a server, so 4 servers hold the viewers, and
a fifth covers for one that fails. Storing 1,500 lines a second is easy. The work is in
sending them.

## Core entities

```mermaid
erDiagram
  STREAM ||--o{ LINE : has
  LINE ||--o| REMOVAL : "taken down by"
  STREAM ||--o{ VIEWER : watched-by
  LINE {
    bigint id
    bigint writer
    text text
    timestamptz at
  }
  REMOVAL {
    bigint line
    timestamptz at
  }
```

A removal names the line by its id and travels the same way as a line.

## API

- A WebSocket to watch. The server sends frames over it. A frame is one message that may hold several
  lines and removals.
- `POST /streams/{id}/lines` with `{text}`: write a line.
- `DELETE /streams/{id}/lines/{line}`: a moderator removes a line.

## Design: each line once to each server

One server cannot hold 200,000 viewers and send 35 GB a second, so the viewers are
spread over many. A line arrives at one of them, and the viewers of all the others
need it too.

```mermaid
flowchart LR
  W[Writer] -->|line| A[Chat server]
  M[Moderator] -->|removal| A
  A -->|publish| C[Stream channel]:::new
  C -->|once each| S1[Chat server 1]
  C -->|once each| S2[Chat server N]
  S1 --> V1[Its viewers]
  S2 --> V2[Its viewers]
  classDef new fill:#dbeafe,stroke:#2563eb
```

The server publishes the line on the stream's channel, in Redis. Every server
subscribes once and passes what it gets to its own viewers. The channel carries one copy for each
server. The open connections carry the rest.

## Design: one frame each half second

**What breaks:** sent one at a time, each line is a write to every viewer. We tried it with 20,000
viewers on 8 server processes, each with a core of its own. At 200 lines a second they were 12
seconds behind, and the removals waited in the same queue.

**Fix:** collect the lines for half a second and send them as one frame. The server builds the frame
once and writes the same bytes to every viewer.

| Lines a second | Each line on its own     | One frame each half second |
| -------------- | ------------------------ | -------------------------- |
| 10             | 1.63 cores               | 0.42 cores                 |
| 50             | 7.39 cores               | 0.48 cores                 |
| 200            | all 8 cores, 12 s behind | 0.83 cores                 |

![One frame each half second keeps the server cost flat](../../../../experiments/live-chat/charts/fanout.svg)

**Cost:** a line waits up to half a second. The middle one arrived after 286 ms. A small stream, say 10
lines a second, can send each line at once.

Every viewer now gets 2 frames a second, however busy the chat is.

## Design: a sample of the chat

A viewer's phone gets 1,500 lines a second. Nobody can read them, and the phone
gets hot.

| Each viewer gets | Each second         |
| ---------------- | ------------------- |
| Every line       | 1,500 lines, 174 KB |
| A sample of 50   | 51 lines, 5.9 KB    |
| A sample of 10   | 10 lines, 1.2 KB    |

![A sample of the chat costs a fraction of all of it](../../../../experiments/live-chat/charts/sample.svg)

- **Fix:** send each viewer at most about 10 lines a second, spread evenly over
  the half second, so a busy second does not become its first lines. The app
  shows the writer's own line at once, and skips it if the sample brings it again. Lines of the streamer and the
  moderators are always sent. Each server takes one sample for all its viewers,
  so it still encodes one frame.
- **Cost:** viewers on two servers see different chats. Few notice, except
  friends who watch together.

> **A good place to stop the first time.** Every viewer now gets a chat they can read, and the servers
> keep up. Try the first four questions of the [drill](../quizzes/live-chat.md). The deep dives below are about a viewer who stops reading, and a line that must go.

## Deep dive: a viewer who cannot keep up

In a smaller test, 5,000 viewers got every line of a chat with 1,500 lines a second, without the sample.
200 more were on connections that take nothing. The server kept writing to them.

- **What breaks:** every line that a viewer does not take waits in the server's memory. In 57
  seconds the 200 added 1,519 MB, about 7.6 MB each, and it never stops growing.
- **Fix:** set a limit on what may wait for one viewer. Past it, first skip their frames. If they have
  not caught up after, say, 30 seconds, close the connection and let the app reconnect.
- **How high is the limit?** Our test used 1 MB. The sample sends only 1.2 KB a second, so 1 MB would be
  14 minutes of chat. With the sample, take 50 KB, which is about 40 seconds.
- **Cost:** a skipped viewer misses lines, and a closed one has to come back.

| The server                         | Memory the 200 added |
| ---------------------------------- | -------------------- |
| Keeps sending                      | 1,519 MB             |
| Skips their frames, sends removals | 262 MB               |
| Closes them                        | 37 MB                |

![A viewer who takes nothing grows the server until it is cut off](../../../../experiments/live-chat/charts/slow.svg)

With the 200 closed, the servers held 355 MB in all for the other 5,000
viewers.

## Deep dive: what a returning viewer sees

- **What breaks:** the app reconnects to an empty chat, and nobody knows what the talk is about.
- **Fix:** each server keeps the last 50 lines of a stream in memory, without the removed ones. It sends
  them to every viewer who opens the stream.
- **Cost:** the lines of the break are gone for that viewer. In a chat this fast, nobody reads back.

## Deep dive: removing a line

A moderator removes an insult. It is on 200,000 screens already.

- **Fix:** send the removal down the same path as a line, by its id. The
  sample never drops a removal, and a skipped viewer is still sent every
  removal. With frames, every reading viewer saw all 17 removals. In one run without
  frames, each line went on its own at 200 a second. The servers fell 12 seconds
  behind, and those viewers saw 2 of 17.
- **A removal missed in a break:** when an app reconnects, or its server gets
  Redis back, the app clears its chat and loads the newest lines without the
  removed ones.
- **Cost:** the line is on screens until the next frame, up to half a second.

## Other designs that work

- **A tree of servers.** For millions of viewers, one layer of servers gets the
  channel and passes it to the next, so no channel feeds thousands of
  servers.
- **Polling.** An app that asks every two seconds for the lines since the last
  id works through any proxy. It costs a request for each viewer every two
  seconds.

## Say it in a minute

"Every viewer getting every line is 300 million deliveries a second, so I cut
the deliveries. A line goes once to each chat server through the stream's
channel. Each server sends its viewers one frame each half second, encoded
once. Each viewer gets a sample of about 10 lines a second, and every removal,
because nobody reads 1,500. A viewer who stops reading gets skipped or closed,
so their lines do not pile up in the server."

Now close the page and say it yourself.

## Built and measured

We built the chat servers with Redis between them and 20,000 viewers on one
machine, sent lines one at a time and in bundles, sampled them, and stopped
some viewers from reading. The code, the results and the guesses the numbers
proved wrong are in the
[live chat experiment](../../../../experiments/live-chat/).
