---
title: Live stream chat
summary: The chat of one live stream, with servers that share every change through Redis and send each viewer a bundle each half second. It measures each line sent alone against bundles, a sample against every line, removals, and three ways to treat a viewer who takes nothing.
source: https://lab.rising.sh/practice/live-chat/
started: 2026-12-16
question: live-chat
status: done
lesson: "One frame each half second, encoded once, keeps the cost of a busy chat flat, and a viewer who reads nothing must be skipped or closed, or their lines pile up in the server."
---

## Brief

Our drill on a live stream chat claimed that a message goes once to each
server, that a bundle each half second cuts the work, that a sample of about
10 lines a second is enough for each viewer, and that a removal must skip the
sample. Nobody had tried them. This experiment builds the chat servers and
measures each claim with tens of thousands of viewers on one machine.

## Design

- Several chat servers share one port. A line or a removal posted to any of
  them goes to a Redis channel, and every server gets it once.
- Each server sends its viewers one frame each half second, with the lines
  and removals that arrived since the last one. The frame is encoded once and
  the same bytes go to every viewer.
- A sample keeps at most a set number of lines a second, evenly spaced over
  the half second. Removals are never sampled.
- A viewer with more than 1 MB waiting is slow. The server treats a slow
  viewer one of three ways: it keeps sending, it skips their frames and sends
  only the removals, or it closes the connection.

## Build

`src/` holds the chat server:

- `protocol.ts`: a line, a removal and a frame.
- `room.ts`: the viewers of one server, the bundle, the sample and the rule
  for slow viewers.
- `server.ts`: one server process. It takes WebSocket viewers and posted
  changes, and listens on the Redis channel.

`bench/` runs the tests:

- `stream.ts`: starts the servers and the viewers, writes the chat, and
  measures processor time, memory and lag once the first three seconds are
  over.
- `viewers.ts`: a process that opens many viewers. One viewer in 20 reads
  every frame and records the lag of each line. The others count frames and
  bytes. A slow viewer pauses its socket and reads nothing.
- `crew.ts`: starts the viewer processes and sends them orders.
- `lab.ts`: an empty Redis on its own processor.

`bun run measure` runs every test twice and writes `results.json` and the
charts. It needs Linux and Redis. The servers, the viewers and Redis each get
their own processors, so the viewers do not take time from the servers.

```sh
cd experiments/live-chat
bun run measure
```

The [lesson](../../skills/system-design/references/lessons/live-chat.md) goes
through the design step by step, with diagrams.

## The data

The chat is made up. Each line is 72 characters of text with an id and the
time it was due. Writers post lines at a steady rate, and one more change each
second removes a line written a second earlier. The viewers connect over eight
local addresses, so the machine has enough ports for all of them.

## Measurements

We ran everything twice on one machine with an AMD EPYC 7B13, 24 cores and
47 GB of memory, with Redis. The 8 chat servers, the viewers and Redis each had
their own cores. The figures below are from the first sitting. The second
agreed within a few percent, except where we say so.

| Claim in our first text | Measured |
| --- | --- |
| A bundle each half second cuts the servers' work. | **Yes.** 0.42 to 0.83 cores for 20,000 viewers, against 1.63 cores to all 8 for each line on its own. |
| A bundle adds a wait of up to half a second. | **Yes.** The median line arrived after 286 ms, and 99 in 100 within 513 ms. |
| A sample of about 10 lines a second is enough for each viewer. | **Yes.** 1.24 KB a second for each viewer, against 174 KB for every line. |
| A removal must skip the sample. | **Yes.** Every reading viewer saw every removal while the sample dropped most lines. |
| Nothing to say about a viewer who stops reading. | **Missed.** 200 of them added 1,519 MB to the servers in 57 seconds. |

### Each line on its own, or a frame each half second

20,000 viewers watched for 20 seconds at each rate. The servers' processor time
and the lag of each line were measured over the last 17 seconds.

| Lines a second | Each line on its own | Median lag | Bundled | Median lag |
| --- | --- | --- | --- | --- |
| 10 | 1.63 cores | 15 ms | 0.42 cores | 286 ms |
| 50 | 7.39 cores | 36.5 ms | 0.48 cores | 274 ms |
| 200 | 7.99 cores | 11,900 ms | 0.83 cores | 280 ms |

![One frame each half second keeps the server cost flat](charts/fanout.svg)

At 200 lines a second, sent one at a time, the 8 servers were busy all the
time and fell 12 seconds behind. Each viewer got 32 lines a second of the 200,
and saw 2 of the 17 removals in time. Bundled, every viewer got 2 frames a
second and every line at all three rates.

### A sample of the chat

5,000 viewers watched a chat of 1,500 lines a second.

| Each viewer gets | Lines a second | KB a second | Viewer processor time |
| --- | --- | --- | --- |
| every line | 1,500 | 174 | 0.60 cores |
| a sample of 50 | 50.6 | 5.86 | 0.14 cores |
| a sample of 10 | 10.1 | 1.24 | 0.11 cores |

![A sample of the chat costs a fraction of all of it](charts/sample.svg)

The sample barely changed the servers' work: 0.65 cores for every line, 0.39
for a sample of 10. They encode one frame for everybody either way. The saving
is on the network and on each viewer's device.

### A viewer who reads nothing

5,000 viewers read the chat of 1,500 lines a second, and 200 more read nothing,
for 60 seconds. We measured the last 57.

| The server | Memory the servers added | Memory in all |
| --- | --- | --- |
| keeps sending | 1,519 MB | 1,838 MB |
| skips their frames, sends removals | 262 MB | 581 MB |
| closes them | 37 MB | 355 MB |

![A viewer who takes nothing grows the server until it is cut off](charts/slow.svg)

Skipping a viewer starts once more than 1 MB waits for them, so the 200 still
hold about 1.3 MB each. Closing them frees it. In all three, every reading
viewer saw all 57 removals.

### What these numbers do not show

- One machine. The viewers connect over the loopback, with no lost packets and
  no real phones, so a slow viewer is one that reads nothing at all.
- 20,000 viewers on 8 servers, not 200,000 on 40. We did not measure how many
  connections one server holds.
- One chat. A server that carries many streams sends each its own frames.
