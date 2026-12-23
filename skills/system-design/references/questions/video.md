---
title: Video streaming
level: advanced
summary: Take an upload of any size over a weak link, and play it without a pause on a fast TV and on a slow phone.
brief: >-
  People upload videos from their phones and computers. Each video should be
  online within minutes, and play on a TV at home and on a phone on a train.
  The page of a video shows how many times it was watched. Design the upload,
  the conversion, the playback and the count.
scale:
  - figure: 50K
    label: videos uploaded a day, 10 minutes long on average, up to 6 GB each
  - figure: 400K
    label: people watching at once at the evening peak
  - figure: 5 Mbit/s
    label: for full HD, and under 0.5 Mbit/s on a weak phone link
  - figure: 20K
    label: views a second on the most popular video of the day
functional:
  - Upload a video of any size. A broken connection does not start it again.
  - Watch a video on any device, with the picture as sharp as the link allows.
  - The video is online a few minutes after its upload ends.
  - The page shows how many times the video was watched.
nonFunctional:
  - Playback starts within 2 seconds and does not pause when the link gets worse.
  - Each viewer gets the picture from a place near them.
  - No view is lost. The count may be a minute old.
  - A failed conversion is done again, and an upload is never lost.
outOfScope:
  - Recommendations, comments and search.
  - Live broadcasts.
  - Ads and copy protection.
concepts:
  - large-files
  - queues-and-retries
  - capacity-arithmetic
  - hot-counters
  - read-through-caching
lesson: video
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the service must do, in three to five short sentences. Cover an
      upload whose link breaks, what viewers on different devices and links get,
      and how soon a video can be watched.
    points:
      - id: upload
        required: true
        text: An upload that survives a broken link.
        ask: A person uploads 6 GB from home, and the link breaks at 90%. What do they expect?
        answer: The upload goes on from where it broke. Only what had not arrived is sent again.
      - id: watch
        required: true
        text: Playback on any device and link.
        ask: The same video plays on a TV with fibre and on a phone on a train. What does each viewer get?
        answer: Each viewer gets the sharpest picture their link carries, and the picture changes when the link does.
      - id: soon-online
        required: true
        text: The video is online soon.
        ask: The upload ends. When can the first viewer watch?
        answer: A few minutes after the upload ends, in every size.
      - id: count
        required: false
        text: A view count on the page.
        answer: The page shows the number of views. The author may be paid by it.
  - kind: non-functional
    minutes: 3
    prompt: >-
      Give each quality a number where you can. Cover how playback must feel to
      a viewer on a train, how much video leaves the system each second in the
      evening, and how exact and how fresh the count is.
    points:
      - id: no-pause
        required: true
        text: Fast start, and no pause.
        ask: What does a viewer on a train notice first, and what annoys them most?
        answer: Playback starts within 2 seconds. A pause to load is worse than a picture that is less sharp for a while.
      - id: bandwidth
        required: true
        text: The size of the peak.
        ask: How much video leaves your system each second at the evening peak?
        answer: 400,000 viewers at up to 5 Mbit each is up to 2 Tbit a second. No single place sends that, so the pieces come from many places near the viewers.
        concept: capacity-arithmetic
      - id: count-late
        required: true
        text: A count that is late but right.
        ask: How exact must the count be, and how fresh?
        answer: No view is lost. A view sent again after a lost answer may count twice. The number on the page may be a minute old.
      - id: storage
        required: false
        text: The storage a day.
        answer: 50,000 videos of 10 minutes at about 12 Mbit for all six sizes together is about 46 TB a day, 17 PB a year.
        concept: capacity-arithmetic
  - kind: entities
    minutes: 2
    prompt: >-
      Name each thing the service must remember, and what it holds. Cover a
      video before and after its conversion, how much of an upload has arrived,
      and what the player fetches.
    points:
      - id: video
        required: true
        text: The video and its state.
        ask: What do you store about a video before and after its conversion?
        answer: "Video: id, owner, title, state (uploading, converting, ready, failed), length."
      - id: upload-parts
        required: true
        text: An upload in parts.
        ask: How does the server know what arrived of a 6 GB upload?
        answer: "Upload: id, video, size, part size, and for each part that arrived its number and its hash."
      - id: renditions
        required: true
        text: Each size, cut in pieces.
        ask: What does the player fetch, piece by piece?
        answer: "Rendition: video, width, bitrate, and a list of pieces of some seconds each, kept in object storage."
      - id: views-row
        required: false
        text: The count is kept apart from the video.
        answer: "Views: video, total, and a log of single views that is added to the total."
  - kind: api
    minutes: 4
    prompt: >-
      Give the calls of an upload, in order, with what goes in and what comes
      back. Cover how it begins, how each piece of the file is sent and checked,
      and how the app goes on tomorrow.
    points:
      - id: start-upload
        required: true
        text: An upload is opened first.
        ask: What does the app call before it sends any byte?
        answer: POST /uploads with the size returns 201 with an upload id and the part size.
        concept: resource-apis
      - id: put-part
        required: true
        text: Each part on its own, with a check.
        ask: How does the app send part 812, and how does the server know it is whole?
        answer: PUT /uploads/{id}/parts/812 with the bytes and their hash. The server returns 201, or 422 when the hash does not match.
        concept: large-files
      - id: resume
        required: true
        text: Ask what arrived.
        ask: The app was closed during the upload. How does it go on tomorrow?
        answer: GET /uploads/{id} lists the parts that arrived. The app sends the others, then POST /uploads/{id}/complete.
      - id: manifest
        required: false
        text: The player reads a list first.
        answer: GET /videos/{id}/manifest lists the sizes and the address of each piece. The pieces come from the CDN.
  - kind: design
    title: The link breaks
    minutes: 4
    scenario: >-
      A teacher uploads a recording of 4 GB from a school whose link drops
      every few minutes. Every attempt so far began again and never ended.
    prompt: >-
      Work out what one drop costs when the file is one long request. Then say
      how you change the upload, how large each piece is, and why not much
      smaller or larger.
    points:
      - id: parts
        required: true
        text: Parts that are kept once they arrive.
        ask: What does a drop cost with one long request, and what with parts?
        answer: With one request a drop loses everything sent so far. With parts of some megabytes a drop loses at most the part in flight.
        concept: large-files
      - id: part-size
        required: true
        text: The part size is a choice.
        ask: Why not parts of 1 KB, or of 1 GB?
        answer: Small parts cost a request and a round trip each. Large parts lose more at each drop. A few megabytes keeps both small.
      - id: parallel-parts
        required: false
        text: Parts can travel at once.
        answer: The app can send several parts at once and in any order, since each part carries its number.
  - kind: design
    title: Online in minutes
    minutes: 5
    scenario: >-
      A film of 2 hours arrives. One machine needs about 2 hours to convert it
      into all the sizes. The author wants it online in 5 minutes.
    prompt: >-
      Say how you get from 2 hours to 5 minutes. Say what is lost when a machine
      dies halfway. Then say if the same trick helps on a single machine.
    points:
      - id: pieces
        required: true
        text: Convert pieces, not the film.
        ask: How do you make the conversion fit in 5 minutes?
        answer: Cut the film into pieces of some seconds, which do not depend on each other. Many machines convert them at once, and the slowest piece sets the time.
      - id: queue
        required: true
        text: A queue of pieces, with retries.
        ask: A machine dies halfway through. What is lost?
        answer: Each piece is a job in a queue. A job that does not finish in time goes back to the queue, so only that piece is done again.
        concept: queues-and-retries
      - id: one-machine
        required: true
        text: Pieces help only across machines.
        ask: Does cutting the film help on one machine?
        answer: A little. One encode kept only half the processors busy, so pieces took 44 s and the whole film 65 s. The large gain comes from more machines.
      - id: piece-size
        required: false
        text: Short pieces cost a little size.
        answer: Each piece starts with a full picture, so shorter pieces make a bigger file.
  - kind: design
    title: Play on a train
    minutes: 5
    scenario: >-
      A viewer watches on a train. The link swings between 3 Mbit and almost
      nothing, every few minutes.
    prompt: >-
      Say what the server keeps so that the quality can change in the middle of
      the film. Say who chooses each next piece, and from what. Then choose for
      a player that has only 3 seconds left but a fast link.
    points:
      - id: ladder
        required: true
        text: Several sizes, cut the same way.
        ask: What does the server keep so the player can change size in the middle?
        answer: Each video in about six sizes, from a small picture for a weak link to full HD. Each is cut at the same seconds, so the player can switch at any piece.
      - id: player-decides
        required: true
        text: The player picks each next piece.
        ask: Who decides the size of the next piece, and from what?
        answer: The player. It knows how full its buffer is and how fast the last pieces came. The server only sends files.
      - id: buffer-rule
        required: true
        text: A low buffer means a smaller piece.
        ask: The last pieces came fast, but the buffer holds 3 seconds. What does the player take?
        answer: A small piece. A buffer near empty means a pause is close, so the player plays it safe until the buffer fills again. Otherwise the measured speed picks the size.
      - id: cdn
        required: false
        text: The pieces come from near the viewer.
        answer: A CDN keeps the popular pieces in each region. The first viewer there fetches from storage, and the rest get the copy.
        concept: read-through-caching
  - kind: deep-dive
    title: Counting views
    minutes: 4
    prompt: >-
      A video goes viral and gets 20,000 views a second. The page should show
      the count, and the author is paid by it. How do you count?
    points:
      - id: one-row
        required: true
        text: One row is one line to wait in.
        ask: What happens when every view adds one to the video's row?
        answer: Every view waits for the one before it on that row. One row took 729 updates a second in our build, not 20,000.
        concept: hot-counters
      - id: log-and-roll
        required: true
        text: Write each view, add them up later.
        ask: How do you take 20,000 views a second and still show a right count?
        answer: Each view is a small insert in a log. Every few seconds a job adds the log to the total and empties it. The page shows the total.
        concept: hot-counters
      - id: recount
        required: false
        text: The log can be checked before it is added.
        answer: The log keeps who watched and when, so false views can be taken out before they are added.
---

The **upload service** takes parts and keeps them in **object storage**. A
**queue** of pieces feeds many **converters**. The **player** reads a manifest,
then fetches each piece from a **CDN** that reads from storage.

```mermaid
flowchart LR
  App -->|parts| U[Upload service]
  U --> O[(Object storage)]
  U -->|pieces| Q[Queue]
  Q --> W1[Converter]
  Q --> W2[Converter]
  W1 --> O
  W2 --> O
  Player -->|manifest| A[Video service]
  Player -->|pieces| CDN
  CDN --> O
  Player -->|views| V[(View log)]
  V -->|every few seconds| T[(Totals)]
```

## The upload

The app opens an upload, then sends parts of a few megabytes, each with its
hash. A part is kept once its hash matches. After a drop the app asks which
parts arrived and sends the rest.

## The conversion

The finished upload is cut into pieces of some seconds. Each piece is a job in
the queue, for every size. Converters take jobs, and a job that does not end in
time goes back. The video is ready when every piece of every size is.

## The playback

The manifest lists the sizes and their pieces. The player fetches one piece at
a time. It picks the size from how fast the last pieces came, and begins with a small
one so that the film starts soon. The CDN keeps the
popular pieces near the viewers.

## The count

Each view is an insert into a log. A job adds the log to the totals every few
seconds and empties it in the same transaction.

## Trade-offs

- Pieces make a conversion fast across machines and a file a little bigger.
- The player follows the speed of the last pieces, so the picture is sometimes less
  sharp than the link allows. In a long tunnel it still pauses.
- The count on the page is some seconds old, so no row is hot.
