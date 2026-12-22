---
title: Video streaming
summary: A real film uploaded over a link that drops, converted whole and in pieces, played over real 3G trips with four rules for picking each piece, and the views of one popular video counted three ways.
source: https://lab.rising.sh/practice/video/
started: 2026-12-16
question: video
status: done
lesson: "Send an upload in parts, so a drop costs one part. On a link that dropped every 30 seconds, parts of 8 MB sent the 557 MB film in 56 s at most, and one request took up to 295 s."
---

## Brief

Our drill on video streaming made claims about four parts of a video site: an
upload should go in parts, a film converts faster cut into pieces, the player
should pick the size of each piece as it plays, and the view count of a popular
video needs more than one row. Nobody had tried them. This experiment checks
each one with a real film, real phone network logs and Postgres.

## Design

- An upload goes in parts. The server keeps a part only when its bytes match
  the hash the client sent, and joins the parts at the end.
- The film is cut into pieces, and each core converts the next piece when it
  finishes one.
- The player gets the film in pieces of 4 seconds, each in six sizes from
  145 kbit/s to 6 Mbit/s. A rule picks the size of the next piece.
- Views go to one row, to one of 16 rows picked at random, or to a log that a
  job adds up every 5 seconds.

## Build

`src/` holds the server and the player:

- `server.ts`: serves each piece at the speed a phone on a trip got, and takes
  uploads one part at a time.
- `player.ts`: plays the film once on every trip under one rule, and prints
  what the viewer saw.
- `trace.ts`: turns a trip's log into the bytes its network could carry at
  each moment.

`bench/` prepares the film and runs the tests:

- `lab.ts`: downloads the film and the trips, converts the film to the six
  sizes with ffmpeg, and starts Postgres.
- `settings.ts`: the sizes, the link and the rules' settings.
- `runs/`: one file for each test below.
- `chart.ts`: draws the charts from `results.json`.

`bun run measure` needs ffmpeg and Postgres 18 on the path. It keeps its files
in `/var/tmp/video-streaming-bench`, and `BENCH_DIR` moves that folder. It
writes `results.json` and the charts.

```sh
cd experiments/video-streaming
bun run measure
```

The [lesson](../../skills/system-design/references/lessons/video.md) goes
through the design step by step, with diagrams.

## Data

- **The film**: Tears of Steel (Blender Foundation, CC BY 3.0), 734 seconds,
  from its 1080p source file.
- **The trips**: the HSDPA logs of Riiser and others (MMSys 2013), real 3G
  trips in Norway by bus, tram, metro, train, ferry and car. Each log holds the
  bytes that arrived in each step of the trip. The logs hold no round trip, so the
  server adds 100 ms to each request. A viewer leaves at twice the film's
  length, finished or not: on the slowest trip, the largest size would take
  most of a day.
- **The upload link**: 100 Mbit/s, which drops at random, on average once
  every 30 seconds.

## Measurements

We ran everything twice on one machine with an AMD EPYC 7B13, 24 cores and 47 GB of memory. The figures below
are from the first sitting. The second agreed within about 1%: the whole film
converted in 65.11 s, for one.

| Claim in our first text | Measured |
| --- | --- |
| An upload in parts survives a dropped link. | **Yes.** Parts of 8 MB took at most 55.73 s, and one request up to 295.16 s. |
| Pieces of 10 seconds on many machines convert a film faster. | **Yes.** 44.13 s against 65.19 s on one machine, and 4.59 s for the slowest piece of 4 seconds. |
| The player picks a smaller piece before its buffer runs dry. | **Yes.** Picking by speed paused on 58 of 86 trips at 754 kbit/s, always the smallest on 52 at 196 kbit/s. |
| One row manages some hundreds of views a second. | **Yes.** 729 a second, and a log 25,294. |

### An upload over a link that drops

The film's 557 MB source went up 5 times each way, with
drops at other moments each time. The bytes alone take 47 s on
this link.

| Way | Finished | Median time | Slowest | Sent again, on average |
| --- | --- | --- | --- | --- |
| One request | 5 of 5 | 132.38 s | 295.16 s | 1,383 MB |
| Parts of 1 MB | 5 of 5 | 104.64 s | 104.74 s | 1 MB |
| Parts of 8 MB | 5 of 5 | 55.13 s | 55.73 s | 2 MB |
| Parts of 64 MB | 5 of 5 | 50.76 s | 55.06 s | 25 MB |

One request sent the file again from the first byte after every drop, and took
up to 295.16 s. Parts of 1 MB waited a round trip each, 558
times. Parts of 64 MB lost more at each drop than parts of 8 MB, 25 MB
against 2 MB on average.

![Parts keep what arrived](charts/upload.svg)

### Converting whole or in pieces

The film converted to 1280 wide with libx264, preset fast and one quality
setting. In pieces, each of the 12 cores took the next piece
when it finished one.

| Way | Time on this machine | Slowest piece | Bytes |
| --- | --- | --- | --- |
| The whole film | 65.19 s |  | 155,729,005 |
| Pieces of 2 s (367) | 45.58 s | 2.54 s | 161,300,435 (+3.6%) |
| Pieces of 4 s (184) | 44.13 s | 4.59 s | 156,631,282 (+0.6%) |
| Pieces of 10 s (74) | 45.89 s | 9.55 s | 154,138,343 (−1%) |

![Pieces convert in parallel](charts/convert.svg)

The whole film kept 12 of the 24 processors
busy, the pieces 22. That is the whole gain on one machine.
The slowest piece is what the film would take with a machine for each piece.

### Four rules for the next piece

Each rule played the film once on each of the 86 trips, all at once.

| Rule | Trips with a pause | Gave up | Mean pause | Mean picture |
| --- | --- | --- | --- | --- |
| Always the best picture | 86 | 85 | 1,181.23 s | 6,055 kbit/s |
| Always the smallest | 52 | 2 | 86.36 s | 196 kbit/s |
| By the speed of the last pieces | 58 | 2 | 99.52 s | 754 kbit/s |
| By the seconds in the buffer | 84 | 3 | 149.57 s | 1,273 kbit/s |

![Asking for the best picture every time stalls the film](charts/abr.svg)

Picking by the buffer switched size 87 times a film, against
25 for picking by speed. It asks for the best size once
25 seconds wait, and on the median trip, 1,054 kbit/s, that piece
takes 23 s. Its reservoir and cushion are Netflix's
(Huang and others, 2014), scaled to our 30 second buffer.

### Counting the views of one video

64 clients counted views of one video for 30
seconds. The log was added to the total every 5 seconds,
and the slowest of those took 133 ms.

| Way | Views a second | Median wait | Slowest 1 in 100 |
| --- | --- | --- | --- |
| One row | 729 | 68.4 ms | 355 ms |
| 16 rows, one at random | 5,798 | 7.04 ms | 68.4 ms |
| A log, added up every few seconds | 25,294 | 2.49 ms | 4.01 ms |

![One row is one line to wait in](charts/views.svg)

Every way counted each view exactly once.

### What these numbers do not show

- The trips are from 3G in 2010 and 2011. A 4G or 5G link is faster, but it
  still drops in tunnels.
- The server sends every piece itself. A CDN would add its own wait on a miss.
- The pieces ran on one machine's cores. A farm of machines also pays to move
  each piece to its converter.
- The upload link drops at random. A real link drops more often on a train
  than at home.
