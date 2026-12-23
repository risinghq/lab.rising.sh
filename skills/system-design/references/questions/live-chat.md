---
title: Live stream chat
level: intermediate
summary: Carry the chat of one stream to 200,000 viewers at 1,500 messages a second, so that every screen keeps up and a removed message disappears everywhere.
brief: >-
  Design the chat beside a live video stream. 200,000 people watch one
  stream, and anyone can write. At the peak, 1,500 messages arrive a second.
  Every viewer sees the chat move within a second or two, and a writer sees
  their own message. A moderator can remove a message, and it must disappear
  from every screen. Some viewers are on a weak phone connection. Design how
  a message reaches every viewer, what each viewer receives, and what the
  server does with a viewer who cannot keep up.
scale:
  - figure: 200,000
    label: viewers of one stream
  - figure: 1,500
    label: messages a second at the peak
  - figure: 100 bytes
    label: a typical message
  - figure: 1 to 2 seconds
    label: for a message to show
functional:
  - Viewers see the chat of the stream as it happens.
  - A viewer writes a message and sees it.
  - A moderator removes a message from every screen.
nonFunctional:
  - A message shows on screens within a second or two.
  - A slow viewer does not slow the others or grow the server without end.
  - A removed message disappears from every screen.
outOfScope:
  - The video itself.
  - Private messages.
  - Keeping the chat after the stream ends.
concepts:
  - live-delivery
  - token-bucket
  - capacity-arithmetic
lesson: live-chat
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the chat must do, in three to five short sentences. Cover what a
      viewer gets on opening the stream, what happens to a message they write,
      and what a moderator can do.
    points:
      - id: watch
        required: true
        text: Viewers see the chat live.
        ask: What does a viewer get when they open the stream?
        answer: An open connection that brings new messages as they arrive, and the last few lines so the chat is not empty.
        concept: live-delivery
      - id: write
        required: true
        text: Viewers write.
        ask: What happens when a viewer sends a message?
        answer: The server checks it and the writer's pace, gives it an id and passes it to every server that holds viewers of the stream.
      - id: remove
        required: true
        text: Moderators remove messages.
        ask: What can a moderator do?
        answer: Remove a message by its id, and stop a viewer from writing.
  - kind: non-functional
    minutes: 4
    prompt: >-
      Work out how many deliveries a second there are if every viewer gets every
      message. Then work out how many servers hold the connections.
    points:
      - id: deliveries
        required: true
        text: Works out the deliveries a second.
        ask: Every viewer gets every message. How many deliveries a second is that?
        answer: 1,500 × 200,000 is 300 million a second. Storing 1,500 messages a second is easy; the work is in sending them.
        concept: capacity-arithmetic
      - id: servers
        required: true
        text: Works out the servers.
        ask: How many servers hold the connections?
        answer: Open connections set the count, more than processor time. At 50,000 connections a server, as in the chat question, that is 4 servers, and one more so that one can fail. Measured, 8 server processes held 20,000 viewers and sent them 200 lines a second in bundles on 0.83 cores.
        concept: capacity-arithmetic
      - id: bytes
        required: false
        text: Works out the bytes for each viewer.
        answer: 1,500 messages of 100 bytes is 150 KB a second for each viewer, 30 GB a second for all of them. Measured, every line cost 174 KB a second for each viewer.
        concept: capacity-arithmetic
  - kind: entities
    minutes: 3
    prompt: >-
      Name what a message holds. Then say what you store when a moderator
      removes one, and how every screen knows which message is meant.
    points:
      - id: message
        required: true
        text: A message with an id.
        ask: What does a message hold?
        answer: An id, the stream, the writer, the text and the time. The id lets a removal name it.
      - id: removal
        required: true
        text: A removal that names a message.
        ask: How does a removal look?
        answer: The id of the message it removes and the time. It travels like a message.
      - id: connection
        required: false
        text: A viewer's connection.
        answer: The server keeps, for each viewer, the open connection, whether they may write and how much waits unsent.
  - kind: api
    minutes: 2
    prompt: >-
      Give the way the app watches the chat, and the calls to write and to
      remove a message. For each, say what goes in and what comes back.
    points:
      - id: calls
        required: true
        text: A connection to watch and calls to write.
        ask: Which calls does the app make?
        answer: "A WebSocket to watch: the server pushes bundles of lines and removals. A call to write a line, and one for a moderator to remove a line by its id."
        concept: resource-apis
  - kind: design
    title: Reaching every viewer
    minutes: 6
    scenario: >-
      The viewers are spread over many servers. A message arrives at one of
      them.
    prompt: >-
      Follow the message from the server where it arrives to viewers on all the
      others. Say how often it is sent between servers. Then say how you make
      fewer writes to each viewer.
    points:
      - id: publish
        required: true
        text: Each message goes once to each server.
        ask: How does a message reach viewers on other servers?
        answer: The server publishes it on the stream's channel. Every server subscribes once and gives it to its own viewers. 40 copies cross between servers, and the rest goes down connections that are open already.
        concept: live-delivery
      - id: bundle
        required: true
        text: Bundles the lines.
        ask: Each line is a write to every viewer. What cuts that?
        answer: Collect the lines for half a second and send them as one frame. The server encodes it once and writes the same bytes to every viewer. Measured with 20,000 viewers, each line on its own took 1.63 cores at 10 lines a second and 7.39 of the 8 cores at 50. At 200 the servers fell 12 seconds behind. Bundled, it took 0.42 to 0.83 cores.
      - id: bundle-lag
        required: false
        text: Knows a bundle adds a wait.
        answer: A line waits up to half a second for its frame. Measured, the median line arrived 286 ms after it was written, and 99 in 100 within 513 ms. Sent on its own, the median was 15 ms.
  - kind: design
    title: What each viewer receives
    minutes: 5
    scenario: >-
      A viewer's phone gets 1,500 lines a second. Nobody can read them, and
      the phone becomes hot.
    prompt: >-
      Say what you send to the phone instead of every line, and how much that
      is. Then say what a viewer sees of the message they have just written.
    points:
      - id: sample
        required: true
        text: Sends a sample.
        ask: What do you send instead?
        answer: At most about 10 lines a second for each viewer, spread evenly over the half second. Measured with a chat of 1,500 lines a second, every line cost each viewer 174 KB a second, and a sample of 10 cost 1.24 KB.
      - id: own
        required: true
        text: Shows the writer's own message.
        ask: A viewer writes and their message is not in the sample. What do they see?
        answer: The app shows its own message at once. Lines of the streamer and the moderators skip the sample too.
      - id: pace
        required: false
        text: Limits how fast each viewer writes.
        answer: A token bucket for each writer, such as one message every few seconds. A slow mode lowers it for everybody when the chat gets busy.
        concept: token-bucket
  - kind: deep-dive
    title: A viewer who cannot keep up
    minutes: 5
    prompt: >-
      200 viewers are on a connection that takes nothing for a minute. The
      server keeps writing to them.
    points:
      - id: buffer
        required: true
        text: Knows the unsent lines pile up on the server.
        ask: Where do the lines go that a viewer does not take?
        answer: In the server's memory, behind each connection, and nothing bounds it. Measured, 200 viewers who read nothing added 1,519 MB to the servers in 57 seconds.
      - id: skip-or-cut
        required: true
        text: Skips or closes a slow viewer.
        ask: What does the server do instead?
        answer: A viewer with more than a set amount waiting is slow, such as 50 KB, about 40 seconds of the sample. Skip their frames but still send removals until they catch up, or close them and let the app reconnect. Measured, skipping held the 200 to 262 MB, and closing them to 37 MB.
  - kind: deep-dive
    title: Removing a message
    minutes: 4
    prompt: >-
      A moderator removes an insult. It is on 200,000 screens already.
    points:
      - id: same-path
        required: true
        text: Sends the removal down the same path.
        ask: How does it disappear?
        answer: As a change on the same channel, by the line's id. Each server puts it in the next frame and the app hides the line. Measured, every reading viewer saw all 17 removals in every run but one. When each line went on its own at 200 a second, they saw only 2 of 17, because the servers were 12 seconds behind.
      - id: skip-sample
        required: true
        text: Removals skip the sample.
        ask: What must the sample and the slow-viewer rule never drop?
        answer: A removal. A screen that misses one keeps the insult. In the build, a viewer whose frames are skipped is still sent every removal.
---

**Chat servers** hold the viewers' connections. A message goes to the stream's
**channel**, and every server gets it once. Each server sends its viewers one
**bundle** each half second, with a **sample** of the lines and every
**removal**.

```mermaid
flowchart LR
  W[Writer] -->|line| A[Chat server]
  M[Moderator] -->|removal| A
  A -->|publish| C[Stream channel]
  C -->|once each| S1[Chat server 1]
  C -->|once each| S2[Chat server 5]
  S1 -->|bundle each half second| V1[Viewers]
  S2 -->|bundle each half second| V2[Viewers]
```

## Reaching every server

One copy of each message for each server. The servers' own connections carry
the rest.

## The sample

A person reads a few lines a second. A sample of about 10 a second looks the
same and costs a small part of the bytes.

## Slow viewers

A server never waits on one viewer. It skips the lines of a viewer whose
connection is full, but still sends the removals. If that does not help, it closes
the viewer, who comes back to the newest lines without the removed ones.

## Trade-offs

- A bundle each half second costs half a second of lag for far less work.
- A sample shows viewers on two servers a different chat.
- Closing a slow viewer frees the server, and the viewer must reconnect.
