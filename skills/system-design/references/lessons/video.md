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

Arithmetic:

- 400,000 viewers at 5 Mbit a second are 2 Tbit a second. No one place sends that, so the film
  has to come from machines near the viewers.
- 50,000 videos of 10 minutes a day are 347 minutes of film for each minute of the day. If one
  machine converts at playing speed, that is about 350 machines.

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
- **Upload:** the file on its way in. It is cut into parts of a few megabytes.
- **Rendition:** the video in one size. It is cut into pieces of a few seconds of film. So a part is
  a slice of the file that was sent, and a piece is a few seconds that can be played.
- **Views:** the total for one video.

## API

```http
POST /uploads                      {size} -> 201 {id, partSize}
PUT  /uploads/{id}/parts/{n}       bytes and their hash -> 201, or 422 if they do not match
GET  /uploads/{id}                 -> the parts that arrived
POST /uploads/{id}/complete        -> 202, the conversion starts
GET  /videos/{id}/manifest         -> what the player can choose from: sizes and pieces
POST /videos/{id}/views            -> 204
```

The pieces themselves come from the CDN, not from the API.

## Design: an upload in parts

The simplest upload is one long request.

**What breaks:** the connection drops, and everything sent so far is lost. We sent a film of 557 MB
over a link that dropped about every 30 seconds. On average, 1,383 MB were sent again.

**Fix:** send parts of a few megabytes, each with its hash. The service keeps a part once its hash
matches. After a drop, the app asks which parts arrived and sends only the rest.

```mermaid
flowchart LR
  A[App] -->|parts, each with a hash| U[Upload service]
  U --> O[(Object storage)]
  U --> D[(Uploads: parts that arrived)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class U,D new
```

**How large is a part?**

| Way            | Median time       | Sent again |
| -------------- | ----------------- | ---------- |
| One request    | 132 s             | 1,383 MB   |
| Parts of 1 MB  | 105 s             | 1 MB       |
| Parts of 8 MB  | 55 s              | 2 MB       |
| Parts of 64 MB | 51 s              | 25 MB      |

Small parts lose little, but each one waits for its answer. Large parts lose more at a drop. Take
about 8 MB.

## Design: keep each video in several sizes

**What breaks:** the phone sent one large file. A weak link cannot carry it, and a television wants
all of it.

**Fix:** convert each video into several sizes, from a small picture for a train to a sharp one for a
television. We use six, so that each step is not too large. The bits a second of a size are called
its bitrate.

**Cost:** storage. The six together take about 12 Mbit for each second of film. 50,000 videos of 10
minutes are 45 TB a day and 16 PB a year.

## Design: convert pieces on many machines

**What breaks:** six sizes take one machine a long time. Suppose it needs as long as the film
itself. A film of 2 hours is then online after 2 hours, and we promised minutes.

**Fix:** cut the film into pieces of 4 seconds. They do not depend on each other, so many machines
convert them at once. The upload service works out where each piece starts and puts a job in a queue
for each piece and size. The converter reads only its few seconds of the file.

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

We converted a film of 12 minutes to one size. One machine took 65 s. The slowest piece of 4
seconds took 4.6 s, so with a machine for each piece the film is done in about that time.

**Why 4 seconds?** Every piece starts with a full picture, which costs bytes. Pieces of 2 seconds
made the film 3.6% larger, and pieces of 4 seconds almost nothing. Longer pieces only make the
slowest one slower.

## Design: send the pieces from near the viewer

2 Tbit a second cannot leave one place. A CDN is a company with machines in many cities that keep
copies of files. The first viewer in a region makes it fetch a piece from our storage. Everybody
after that gets the copy.

This works because a piece never changes. The server only sends files.

## Design: the player picks each piece

**What breaks:** on a train, the link is fast, then slow, then gone. No single size is right for the
whole trip.

**Fix:** every size is cut at the same seconds, so the player can change the size at any piece. It
first loads the list of sizes and pieces, which is called the manifest. Then it fetches one piece
at a time.

```mermaid
flowchart LR
  P[Player] -->|manifest| V[Video service]
  P -->|pieces| C[CDN]
  C -->|first viewer in a region| O[(Object storage)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class P,C new
```

The first piece comes in a small size, so it arrives soon. The film begins with it, and the next
pieces are sharper. That is how we meet the 2 seconds.

## Design: load ahead of the picture

**What breaks:** the link stops for five seconds, and the film stops with it.

**Fix:** the player fetches ahead of what is on the screen. The seconds it already has are its
buffer. While the buffer has something, the picture runs on through a slow moment. When it is empty,
the film pauses. Ours holds 30 seconds.

**Cost:** a viewer who leaves has loaded up to 30 seconds for nothing.

## Design: which size next?

The player can look at how fast the last three pieces came, and take the largest size that this speed
can carry. We played a film over 86 real trips by bus, train and ferry, with a slow phone link:

| Rule                            | Trips with a pause | Mean picture |
| ------------------------------- | ------------------ | ------------ |
| Always the best picture         | 86                 | 6,055 kbit/s |
| Always the smallest             | 52                 | 196 kbit/s   |
| By the speed of the last pieces | 58                 | 754 kbit/s   |

So pick by speed. It paused on few more trips than the smallest size, with a far sharper picture.

**Cost:** it cannot remove every pause. The ones that are left come from tunnels, where the link is
gone for longer than the buffer lasts.

## Design: count views in a log

The popular video of the day gets 20,000 views a second. The simplest count adds one to its row
for each view.

**What breaks:** only one change to a row can run at a time, and all others wait in line. One row took
729 views a second.

**Fix:** each view is a new row in a log, so nobody waits for anybody. Every few seconds a job counts
the log and adds the result to the total.

```mermaid
flowchart LR
  P[Player] -->|one insert per view| L[(View log)]
  L -->|every few seconds| T[(Totals)]
  Page --> T
  classDef new fill:#dbeafe,stroke:#2563eb
  class L new
```

The log took 25,294 views a second.

**Cost:** the count is a few seconds old, and we allowed a minute. See
[hot counters](../concepts/hot-counters.md) for more ways to do this.

> **A good place to stop the first time.** A video now goes from a phone to every screen. Try the
> first questions of the [drill](../quizzes/video.md). The deep dives are short, and all of them ask
> what happens on a bad day.

## Deep dive: the counting job dies halfway

- **What breaks:** the job added the views to the total and died before it emptied the log. The next
  one counts them again.
- **Fix:** do both in one transaction. It takes the rows out of the log and adds their number to each
  video, or it does nothing at all.
  `DELETE … RETURNING` hands the deleted rows to the update below it:

```sql
WITH moved AS (DELETE FROM view_log RETURNING video)
UPDATE videos SET views = views + n
FROM (SELECT video, count(*) AS n FROM moved GROUP BY video) c
WHERE id = c.video;
```

- **Cost:** none that we saw. The log and the totals must be in the same database.

## Deep dive: a converter dies

- **What breaks:** a machine takes piece 812 of the full HD size and dies.
- **Fix:** a machine gets each job for a limited time, which is called a lease. When the time ends
  with no result, the job goes back to the queue and another machine converts that piece.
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
- **Pick by the buffer.** The player asks for a better picture when its buffer is full. It gave a
  sharper picture in our test, and paused on 84 of the 86 trips. It needs a buffer of minutes, not
  30 seconds.
- **Fewer sizes for videos nobody watches.** Most uploads get few views.
  Convert two sizes first and the rest only when a video gets watched.

## Say it in a minute

"The app opens an upload and sends parts of a few megabytes, each with its
hash. A drop costs the part in flight, and the app asks which parts arrived
before it goes on. The finished upload is cut into pieces of some seconds. A
queue of pieces feeds many converters, so the slowest piece sets the time, and
a dead converter costs one piece. Each video
is kept in six sizes cut at the same seconds. The player picks each next piece
from how fast the last ones came, so a weak link makes the picture smaller,
and it pauses less often than always asking for the best. The CDN keeps the popular pieces near the viewers. Each view is
an insert in a log that a job adds to the total every few seconds, so no row
is hot."

Now close the page and say it yourself.

## Built and measured

We built the upload service, a converter and a player, and ran every claim
above with ffmpeg on the film Tears of Steel (CC BY 3.0, Blender Foundation),
over real 3G trips from the HSDPA dataset (Riiser et al., MMSys 2013), and a
view counter on Postgres 18. The code, the results and the guesses the numbers
proved wrong are in the
[video streaming experiment](../../../../experiments/video/).
