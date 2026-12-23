---
title: Video streaming
summary: Take an upload in parts, convert pieces on many machines at once, let the player pick each piece by the speed it just saw, and count the views.
---

# Worked example: video streaming

## The problem

People upload videos from their phones and computers. Each video should be
online within minutes, and play on a TV at home and on a phone on a train. The
page of a video shows how many times it was watched.

- Scale: 50,000 uploads a day, 10 minutes long on average and up to 6 GB each.
  400,000 people watch at once at the evening peak. Full HD needs 5 Mbit a
  second, and a weak phone link carries under 0.5. The most popular video of
  the day gets short bursts of 20,000 views a second.
- Out of scope: recommendations, comments, search, live broadcasts, ads and
  copy protection.

Four questions change the design. Ask them, then state the answer you assume:

- **Does an upload start again after a drop?** No. Only what had not arrived
  is sent again.
- **How soon is a video online?** A few minutes after the upload ends, in
  every size.
- **Which is worse, a pause or a blurry picture?** A pause. The picture may get
  less sharp for a while.
- **How fresh is the count?** A minute old is fine. No view is lost. A view
  sent again after a lost answer may count twice.

## Functional requirements

- A person uploads a video of any size. A broken connection does not start it
  again.
- A viewer watches on any device, with the picture as sharp as the link allows.
- The video is online a few minutes after its upload ends.
- The page shows how many times the video was watched.

## Non-functional requirements

- Playback starts within 2 seconds and pauses as little as the link allows.
- Each viewer gets the picture from a place near them.
- No view is lost. The count may be a minute old.
- A failed conversion is done again, and an upload is never lost.

### Arithmetic

- Out at the peak: 400,000 viewers at up to 5 Mbit is up to 2 Tbit a second.
  No one place sends that, so the pieces come from a CDN near the viewers.
- Stored: we keep each video in six sizes, from a small picture for a weak phone link
  to a sharp one for a television. Together they take about 12 Mbit for each second of
  film. 50,000 videos of 10 minutes are then about 46 TB a day and 17 PB a year.
- Converted: that is 347 minutes of film each minute, so about 350 machines if
  one converts at playing speed.
- In: 50,000 uploads of a few hundred megabytes each is tens of terabytes a
  day, sent over home and school links that break.

## Core entities

```mermaid
erDiagram
  VIDEO ||--o| UPLOAD : "arrives as"
  UPLOAD ||--o{ PART : holds
  VIDEO ||--o{ RENDITION : "plays as"
  RENDITION ||--o{ PIECE : "cut into"
  VIDEO ||--|| VIEWS : counts
```

- **Video:** id, owner, title, state (uploading, converting, ready, failed),
  length.
- **Upload:** id, video, size, part size, and for each part that arrived its
  number and its hash.
- **Rendition:** video, width, bitrate, and the list of its pieces of some
  seconds each, kept in object storage.
- **Views:** video and total, plus a log of single views that is added to the
  total.

## API

```http
POST /uploads                      {size} -> 201 {id, partSize}
PUT  /uploads/{id}/parts/{n}       bytes, x-sha256 -> 201, or 422 on a bad hash
GET  /uploads/{id}                 -> the parts that arrived
POST /uploads/{id}/complete        -> 202, the conversion starts
GET  /videos/{id}/manifest         -> the sizes and the address of each piece
POST /videos/{id}/views            -> 204
```

The pieces themselves come from the CDN, not from the API.

## Design: an upload in parts

```mermaid
flowchart LR
  A[App] -->|parts, each with a hash| U[Upload service]
  U --> O[(Object storage)]
  U --> D[(Uploads: parts that arrived)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class U,D new
```

The app opens an upload, then sends parts of a few megabytes, each with its
hash. A part is kept once its hash matches. After a drop the app asks which
parts arrived and sends the rest. With one long request a drop loses everything
sent so far.

We uploaded the 557 MB source of a film over a link of
100 Mbit that dropped at random, once in
30 seconds on average, with a round trip of
100 ms:

| Way            | Finished | Median time | Slowest  | Sent again, on average |
| -------------- | -------- | ----------- | -------- | ---------------------- |
| One request    | 5 of 5   | 132.38 s    | 295.16 s | 1,383 MB               |
| Parts of 1 MB  | 5 of 5   | 104.64 s    | 104.74 s | 1 MB                   |
| Parts of 8 MB  | 5 of 5   | 55.13 s     | 55.73 s  | 2 MB                   |
| Parts of 64 MB | 5 of 5   | 50.76 s     | 55.06 s  | 25 MB                  |

![Parts keep what arrived](../../../../experiments/video/charts/upload.svg)

Each way ran 5 times, each time with drops at other moments. The
bytes alone take 47 s on this link.

One request took 132.38 s in the median run and
295.16 s in the slowest. Every drop sent the file again from the
first byte, 1,383 MB on average. It was fast only when no drop came.

Parts of 8 MB took 55.13 s, never more than
55.73 s, and sent 2 MB again on average. Parts of
1 MB lost almost nothing at a drop but took 104.64 s, because each of
the 558 parts waits a round trip for its answer. Parts of
64 MB were fastest in the median, 50.76 s, but a drop costs up to a
whole part: they sent 25 MB again on average and took up to
55.06 s.

So send the upload in parts of a few megabytes, and keep each part whose hash
matches. A drop then costs one part, and the time stays close to the time of
the bytes.

## Design: convert pieces on many machines

```mermaid
flowchart LR
  U[Upload service] -->|one job per piece and size| Q[Queue]
  Q --> W1[Converter]
  Q --> W2[Converter]
  Q --> W3[Converter]
  W1 --> O[(Object storage)]
  W2 --> O
  W3 --> O
  classDef new fill:#dbeafe,stroke:#2563eb
  class Q,W1,W2,W3 new
```

A film of 2 hours takes one machine about as long to convert into every size.
Cut it into pieces of some seconds, which do not depend on each other, and many
machines convert them at once. Each piece is a job in a queue. A job that does
not finish in time goes back, so a machine that dies costs one piece.

We converted the 734 seconds of
[Tears of Steel](https://mango.blender.org/) to 1280 wide on a machine of
12 cores, once as one job and once in pieces:

| Way                 | Time on this machine | Slowest piece | Bytes               |
| ------------------- | -------------------- | ------------- | ------------------- |
| The whole film      | 65.19 s              |               | 155,729,005         |
| Pieces of 2 s (367) | 45.58 s              | 2.54 s        | 161,300,435 (+3.6%) |
| Pieces of 4 s (184) | 44.13 s              | 4.59 s        | 156,631,282 (+0.6%) |
| Pieces of 10 s (74) | 45.89 s              | 9.55 s        | 154,138,343 (−1%)   |

![Pieces help only across machines](../../../../experiments/video/charts/convert.svg)

On this one machine, pieces of 4 seconds took 44.13 s and the
whole film 65.19 s. One encode of the whole film kept about
12 of the 24 processors busy, and pieces on
every core kept 22 busy. The large gain needs more machines.
With one machine for each piece, the film is done when its slowest piece is:
4.59 s for pieces of 4 seconds.

Short pieces cost bytes, because each one starts with a full picture. Pieces of
2 seconds made the film +3.6% larger. Pieces of 4 or 10 seconds
cost almost nothing.

## Design: the player picks each piece

```mermaid
flowchart LR
  P[Player] -->|manifest| V[Video service]
  P -->|pieces| C[CDN]
  C -->|first viewer in a region| O[(Object storage)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class P,C new
```

Each video is kept in six sizes, each cut at the same seconds, so the player
can switch at any piece. The player fetches one piece at a time and picks its
size. The server only sends files.

The player fetches ahead of what is on the screen. The seconds it already has are its
buffer. While the buffer has something, the picture runs on through a slow moment. When
it is empty, the film pauses. Our player holds 30 seconds.

We played the film over 86 real 3G trips in Norway, by bus, tram,
metro, train, ferry and car, from the HSDPA logs of Riiser and others (MMSys 2013), with four rules
for the next piece. A viewer gives up at twice the film's length, finished or
not:

| Rule                            | Trips with a pause | Gave up | Mean pause | Mean picture |
| ------------------------------- | ------------------ | ------- | ---------- | ------------ |
| Always the best picture         | 86                 | 85      | 1,181.23 s | 6,055 kbit/s |
| Always the smallest             | 52                 | 2       | 86.36 s    | 196 kbit/s   |
| By the speed of the last pieces | 58                 | 2       | 99.52 s    | 754 kbit/s   |
| By the seconds in the buffer    | 84                 | 3       | 149.57 s   | 1,273 kbit/s |

![Picking by speed pauses almost as rarely as the smallest size](../../../../experiments/video/charts/abr.svg)

Always the best picture paused on every trip, and 85 viewers gave
up before the end. On average they saw 283 s of the film.

Always the smallest paused least, on 52 trips, with a picture
of 196 kbit/s. Its pauses come from dead stretches. Only
1 trip averaged under that speed, but tunnels and gaps between
masts cut the link for longer than the 30 seconds the buffer holds. No rule
plays through those.

Picking by the speed of the last three pieces paused on
58 trips, with a picture of 754 kbit/s. It
pauses a little more than the smallest size, with a far sharper picture.

Picking by the buffer gave the sharpest picture of the three that finished,
1,273 kbit/s, and paused on 84 trips. It asks for the
best size whenever the buffer holds 25 seconds, whatever the speed. On the
median trip's 1,054 kbit/s, one 4 second piece of the best size
takes 23 s to arrive, and the buffer runs dry while it
waits. The rule comes from Netflix (Huang and others, SIGCOMM 2014), whose
player held four minutes of video. With 30 seconds there is no room for one
slow piece.

## Design: count views in a log

```mermaid
flowchart LR
  P[Player] -->|one insert per view| L[(View log)]
  L -->|every few seconds| T[(Totals)]
  Page --> T
  classDef new fill:#dbeafe,stroke:#2563eb
  class L new
```

```sql
WITH moved AS (DELETE FROM view_log RETURNING video)
UPDATE videos SET views = views + n
FROM (SELECT video, count(*) AS n FROM moved GROUP BY video) c
WHERE id = c.video;
```

The job deletes the log and adds it to the totals in one transaction, so a view
is counted once even when the job dies halfway.

We counted views of one video from 64 clients for
30 seconds, three ways:

| Way                               | Views a second | Median wait | Slowest 1 in 100 |
| --------------------------------- | -------------- | ----------- | ---------------- |
| One row                           | 729            | 68.4 ms     | 355 ms           |
| 16 rows, one at random            | 5,798          | 7.04 ms     | 68.4 ms          |
| A log, added up every few seconds | 25,294         | 2.49 ms     | 4.01 ms          |

![One row is one line to wait in](../../../../experiments/video/charts/views.svg)

One row took 729 views a second, because every view waits for
the lock that the view before it holds. Sixteen rows spread that line. The log
took 25,294, more than the 20,000 a second of the day's most
popular video, and the job that added it up every 5 seconds
never took more than 133 ms. All three ways counted every view
exactly once.

So each view goes into a log, and a job adds the log to the total. Once a minute
is enough, since a count a minute old is fine.

## Deep dive: a converter dies

- **What breaks:** a machine takes piece 812 of the 1080p size and dies.
- **Fix:** the job has a lease. When it ends with no result, the job goes back
  to the queue and another machine converts that piece.
- **Cost:** one piece is done twice. A piece written twice is the same file,
  so a late second copy does no harm.

## Deep dive: a video goes viral

- **What breaks:** the first viewers in each region all ask the CDN for pieces
  it does not hold yet, and every miss goes to storage.
- **Fix:** the CDN sends one request to storage for each piece and makes the
  others wait for it. After the first piece, every viewer in that region gets
  the copy.
- **Cost:** the first viewers in a region start a little later.

## Other designs that work

- **Convert on upload, in a streaming way.** The service can convert parts as
  they arrive, so a video is online seconds after its upload ends. It needs
  pieces that start on a full picture, which the source may not have.
- **Several rows for one counter.** Each view adds one to one of 16 rows, and
  the page adds them up. It spreads the wait without a job, and the count is
  always fresh. Sixteen rows took 5,798 views a second in our build, so 20,000
  needs a log or many more rows.
- **Fewer sizes for videos nobody watches.** Most uploads get few views.
  Convert two sizes first and the rest only when a video gets watched.

## Say it in a minute

"The app opens an upload and sends parts of a few megabytes, each with its
hash. A drop costs the part in flight, and the app asks which parts arrived
before it goes on. The finished upload is cut into pieces of some seconds. A
queue of pieces feeds many converters, so the slowest piece sets the time, and
a dead converter costs one piece. On one machine pieces help only a little. Each video
is kept in six sizes cut at the same seconds. The player picks each next piece
from how fast the last ones came, so a weak link makes the picture smaller
rather than pausing. The CDN keeps the popular pieces near the viewers. Each view is
an insert in a log that a job adds to the total every few seconds, so no row
is hot."

Now say it yourself in [the practice question](https://lab.rising.sh/problems/video/).

## Built and measured

We built the upload service, a converter and a player, and ran every claim
above with ffmpeg on the film Tears of Steel (CC BY 3.0, Blender Foundation),
over real 3G trips from the HSDPA dataset (Riiser et al., MMSys 2013), and a
view counter on Postgres 18. The code, the results and the guesses the numbers
proved wrong are in the
[video streaming experiment](../../../../experiments/video/).
