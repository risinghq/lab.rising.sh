---
title: Video streaming
summary: A real film uploaded over a link that drops, converted whole and in pieces, played over real 3G trips with four rules for picking each piece, and the views of one popular video counted three ways.
source: https://lab.rising.sh/practice/video/
started: 2026-12-16
status: done
lesson: "{{LESSON}}"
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
  server adds 100 ms to each request.
- **The upload link**: 100 Mbit/s, which drops at random, on average once
  every 30 seconds.

{{MEASUREMENTS}}
