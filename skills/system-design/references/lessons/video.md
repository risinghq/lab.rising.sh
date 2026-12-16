---
title: Upload, convert and play video on any link
summary: Take an upload in parts that survive a broken link, convert pieces on many machines at once, let the player pick each next piece by its buffer, and count views in a log that is added up later.
---

# Worked example: video streaming

## The problem

People upload videos from their phones and computers. Each video should be
online within minutes, and play on a TV at home and on a phone on a train. The
page of a video shows how many times it was watched.

- Scale: 50,000 uploads a day, 10 minutes long on average and up to 6 GB each.
  400,000 people watch at once at the evening peak. Full HD needs 5 Mbit a
  second, and a weak phone link carries under 0.5. The most popular video of
  the day gets 20,000 views a second.
- Out of scope: recommendations, comments, search, live broadcasts, ads and
  copy protection.

Four questions change the design. Ask them, then state the answer you assume:

- **Does an upload start again after a drop?** No. Only what had not arrived
  is sent again.
- **How soon is a video online?** A few minutes after the upload ends, in
  every size.
- **Which is worse, a pause or a blurry picture?** A pause. The picture may get
  less sharp for a while.
- **How fresh is the count?** A minute old is fine. No view is lost or counted
  twice.

In the steps below, **Met** marks what our first answer, the
[video streaming drill](https://lab.rising.sh/drills/video-streaming/), got
right, and **Missed** marks what it got wrong.

## Functional requirements

- A person uploads a video of any size. A broken connection does not start it
  again.
- A viewer watches on any device, with the picture as sharp as the link allows.
- The video is online a few minutes after its upload ends.
- The page shows how many times the video was watched.

## Non-functional requirements

- Playback starts within 2 seconds and does not pause when the link gets
  worse.
- Each viewer gets the picture from a place near them.
- No view is lost. The count may be a minute old.
- A failed conversion is done again, and an upload is never lost.

### Arithmetic

- Out at the peak: 400,000 viewers at up to 5 Mbit is up to 2 Tbit a second.
  No one place sends that, so the pieces come from a CDN near the viewers.
- Stored: 50,000 videos of 10 minutes, at about 3 Mbit for all sizes
  together, is about 11 TB a day and 4 PB a year.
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

We uploaded the ⟨upload.mb⟩ MB source of a film over a link of
⟨upload.linkMbit⟩ Mbit that dropped at random, once in
⟨upload.dropSeconds⟩ seconds on average, with a round trip of
⟨upload.rttMs⟩ ms:

| Way | Finished | Time | Sent again |
| --- | --- | --- | --- |
⟨upload.table⟩

![Parts keep what arrived](../../../../experiments/video-streaming/charts/upload.svg)

⟨upload.prose: one request vs parts; small parts pay a round trip each, large
parts lose more at a drop⟩

> **Met:** ⟨⟩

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

We converted the ⟨convert.filmSeconds⟩ seconds of
[Tears of Steel](https://mango.blender.org/) to 1280 wide on a machine of
⟨convert.cores⟩ cores, once as one job and once in pieces:

| Way | Time on this machine | Slowest piece | Bytes |
| --- | --- | --- | --- |
⟨convert.table⟩

![Pieces help only across machines](../../../../experiments/video-streaming/charts/convert.svg)

⟨convert.prose: on one machine pieces take about as long as the whole film,
since the encoder already uses every core. With a machine per piece the film
is done when the slowest piece is. Shorter pieces make a bigger file, because
each starts with a full picture.⟩

> **Met:** ⟨⟩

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

We played the film over ⟨abr.trips⟩ real 3G trips in Norway, by bus, tram,
metro, train, ferry and car, from the HSDPA logs of Riiser and others (MMSys 2013), with four rules
for the next piece:

| Rule | Trips with a pause | Mean pause | Mean picture |
| --- | --- | --- | --- |
⟨abr.table⟩

![The buffer rule pauses least](../../../../experiments/video-streaming/charts/abr.svg)

⟨abr.prose⟩

> **Met:** ⟨⟩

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

We counted views of one video from ⟨views.clients⟩ clients for
⟨views.seconds⟩ seconds, three ways:

| Way | Views a second |
| --- | --- |
⟨views.table⟩

![One row is one line to wait in](../../../../experiments/video-streaming/charts/views.svg)

⟨views.prose⟩

> **Missed:** ⟨⟩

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
  always fresh.
- **Fewer sizes for videos nobody watches.** Most uploads get few views.
  Convert two sizes first and the rest only when a video gets watched.

## Say it in a minute

"The app opens an upload and sends parts of a few megabytes, each with its
hash. A drop costs the part in flight, and the app asks which parts arrived
before it goes on. The finished upload is cut into pieces of some seconds. A
queue of pieces feeds many converters, so the slowest piece sets the time, and
a dead converter costs one piece. On one machine pieces do not help. Each video
is kept in six sizes cut at the same seconds. The player picks each next piece
from how full its buffer is, so a weak link makes the picture smaller rather
than pausing. The CDN keeps the popular pieces near the viewers. Each view is
an insert in a log that a job adds to the total every few seconds, so no row
is hot."

Now say it yourself in [the practice question](https://lab.rising.sh/practice/video/).

## How this lesson was made

We built the upload service, a converter and a player, and ran every claim
above with ffmpeg on the film Tears of Steel (CC BY 3.0, Blender Foundation),
over real 3G trips from the HSDPA dataset (Riiser et al., MMSys 2013), and a
view counter on Postgres 18. The code and every figure are in the
[experiment](../../../../experiments/video-streaming/).
