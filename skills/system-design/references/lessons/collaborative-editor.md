---
title: Collaborative editor
summary: A hundred people type in one document, some of them offline. Every copy ends the same, and an acknowledged edit survives a crash.
---

# Worked example: a collaborative editor

## The problem

A newsroom writes a story in one shared document. Every reporter's words and
cursor show on the other screens while they write. Someone on a train can lose
their connection, keep writing, and join again later.

- Scale: 1 billion documents, 2 million open at the busiest hour, up to 100
  editors on one, 5 edits a second from a steady typist.
- Out of scope: comments, images, sharing rules, version history for users.

Four questions change the design. Ask them, then state the answer you assume:

- **What do we promise about an edit?** Your own typing shows at once. People in
  your region see it within 200 ms. Once we acknowledge it, it survives a crash.
- **How long can someone stay offline?** Up to 30 days with a normal merge. After
  that we keep their text, but a person has to place it.
- **What happens when two people type in one spot?** Both texts stay, in the same
  order on every screen.
- **Is the text plain?** The first version is. [Bold and headings](../further/collaborative-editor.md)
  can come after it.

## Functional requirements

- A person creates a document and opens it at its latest content.
- Several people type in one document, and each letter reaches the others' screens.
- An editor sees the names and cursors of the others.
- An editor works offline, and their changes merge when they return.

## Non-functional requirements

- Your own typing shows at once.
- Others in the region see it within 200 ms.
- Every copy ends the same.
- An edit that shows as saved survives a crash.
- Opening takes about a second.

Arithmetic: 2 million open documents with 2 or 3 people each is about 5 million
connections. One server of ours held 48,000. At 50,000 a server, that is 100 servers. If one person in
ten types five keys a second, each server takes 25,000 edits a second. Our build took
64,000 in a good run. In a run where the disk paused it took 21,668, which is too few. So
start with more servers, such as 150.

## Core entities

```mermaid
erDiagram
  DOCUMENT ||--o{ EDIT : "changed by"
  DOCUMENT ||--o{ SNAPSHOT : "saved as"
  DOCUMENT ||--o{ SESSION : "open in"
  PERSON ||--o{ SESSION : has
  SESSION ||--o{ EDIT : makes
  SESSION ||--o| CURSOR : shows
```

- **Document:** the title, its owner and a pointer to its latest snapshot.
- **Edit:** one change to the text, with its document, its version and the session
  that made it.
- **Snapshot:** the full text at one version, saved now and then. Opening a document then
  need not start from its first edit.
- **Session:** one open editor. A person with two tabs has two.
- **Cursor:** where a session is in the text. It is never stored.

## API

- `POST /docs` returns `201 {id}`.
- `GET /docs/{id}` returns `200 {content, version}`, `403` or `404`.
- `WebSocket /docs/{id}/live` is a connection that stays open, so both sides can send at any
  moment. It carries these messages:

```text
editor -> server   join   {session: "mila", fromVersion: 41}
editor -> server   edit   {base: 41, insert: "s", at: 9}
server -> editor   edits  [{version: 42, session: "mila", insert: "s", at: 9},
                           {version: 43, session: "omar", insert: ".", at: 10}]
both ways          cursor {session, at: 10, version: 43}
```

`base` is the last version the editor had seen. Everyone gets the same message
of stored edits. When Mila finds her own session in it, that is her
acknowledgement.

> **Common mistake:** naming a sync message without its fields. Write down what
> the editor sends to say "this is what I have": here, `fromVersion` in `join`
> and `base` in each `edit`.

## Design: start by saving the whole text

The simplest editor loads the text, and sends all of it back when a person saves. It
needs one table and two calls.

Mila and Omar both open "The flood". Mila adds an "s" and saves. Omar adds a full stop
and saves a second later. His text replaces hers, and the "s" is gone. The last save
wins, and with a hundred people typing, nearly every save loses somebody's work.

So the editor sends only what changed, such as "insert s at 9". The server keeps every
one of these edits in a list, the edit log, and nobody's text is replaced. The designs
below answer two questions that follow: how to open a document that is a list of edits,
and who decides the order when two edits arrive together.

## Design: open a snapshot and the edits after it

Reading a document from its first edit gets slower with every letter. So the service
also saves the whole text now and then. This is a snapshot.

```mermaid
flowchart LR
  E[Editor] -->|GET /docs/id| D[Document service]
  D -->|text at version V| S[(Snapshot store)]
  D -->|edits after V| L[(Edit log)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class D,S,L new
```

The document service reads the latest snapshot, applies the edits after it, and
returns the text with its version. Snapshots are files, so they go to object storage. The
edit log is a database. At the peak all documents together make 2.5 million edits a second,
which is too much for one. Split it by document id: between 40 databases, by our best run,
and 116, by our worst.

## Design: one server orders the edits

**What is missing:** two people type in the same moment. If each of them reaches a different
server, each server puts its own edit first, and the two screens end with different texts.
Somebody has to decide the order, so give every document one server.

```mermaid
flowchart LR
  E[Editors] <-->|WebSocket| LB[Router: hash of doc id]
  LB <--> C[Collaboration server]
  C -->|append, then ack| L[(Edit log)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class LB,C new
```

The router hashes the document id, so everyone in a document reaches one server.
That server gives each edit the next version number. The router checks each server
every second. After three misses it sends that server's documents to the others, so
people wait a few seconds.

Version 41 reads "The flood", nine characters. Mila adds an "s" at the end while
Omar adds a full stop in the same place:

1. Each editor shows its own change at once.
2. Mila's edit arrives first. The server stores it as version 42.
3. Omar's edit was made on 41. The server moves it past 42, so it becomes an
   insert at 10, and stores it as version 43.
4. Omar's editor receives 42. His full stop is still pending, so the editor
   applies the same rule and puts the "s" before it.

Both screens read "The floods." This method is operational transformation, or OT. See
[real-time collaboration](../concepts/real-time-collaboration.md).

## Design: keep cursors out of the log

**What is missing:** Mila wants to see where Omar is writing. His cursor moves many times a
second, and nobody needs to know tomorrow where it was.

```mermaid
flowchart LR
  E[Editors] <-->|WebSocket| LB[Router: hash of doc id]
  LB <--> C[Collaboration server]
  C -->|append, then ack| L[(Edit log)]
  C --- M[Cursors, in memory only]
  classDef new fill:#dbeafe,stroke:#2563eb
  class M new
```

Cursors use the same socket and are never written to the log. A lost cursor
update does not matter, because the next one replaces it. A cursor disappears
when its session is silent for 30 seconds. Each screen moves the cursors it
shows when text is inserted before them.

## Design: offline edits wait in the browser

**What is missing:** without a connection there is no server to order the edits, and a closed
browser would lose them.

```mermaid
flowchart LR
  E[Editor] --> Q[(Browser storage: pending edits)]
  Q -->|on return: join, then edits| LB[Router: hash of doc id]
  LB <--> C[Collaboration server]
  C -->|append, then ack| L[(Edit log)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class Q new
```

Lena loses her connection at version 120 and keeps writing. Her edits wait in
browser storage. When she returns, the others are at 400. She joins from 120,
receives 121 to 400, and sends her edits. The server moves them past what she
missed. It is the same rule as live typing with a longer list.

A long list can be made short first. All that Lena typed is joined into one edit, and so are
the 280 edits she missed. The rule then runs once.

The editor tells her the truth about her text: "Saved" only when every edit is
acknowledged, and "Saved on this device" until then.

> **A good place to stop the first time.** The editor now does everything the requirements
> ask on a normal day. Close the page and say it aloud. Each deep dive below breaks one
> promise and repairs it, and each one stands alone. Take them one at a time.

## Deep dive: open and go live in one step

Mila opens a document at version 41. While her socket connects, other people keep
typing.

```mermaid
sequenceDiagram
  participant A as Mila
  participant C as Collaboration server
  participant L as Edit log
  A->>C: join from 41
  Note over C: wait until edits already received are stored
  Note over C: memory has the last edits, from 56
  C->>L: read 42 to 55
  L-->>C: 42 to 55
  C-->>A: 42 to 55
  Note over C: in one step: send 56 to 60 from memory, and add Mila
  C-->>A: 61, then live edits
```

- **What breaks:** if the server reads the log first and adds Mila second, an edit
  stored between the two steps never reaches her. Her copy is wrong from then
  on.
- **Fix:** the server keeps the last few thousand edits of an open document in
  memory. It reads the older ones from the log. Then it sends the rest from memory
  and adds her, and nothing else runs between those two. Versions have no gaps, so
  her editor can check that each one follows the last. If one is missing, it joins
  again.
- **Cost:** some memory for each open document. A join also waits for one write to
  the log. Without that wait, Mila's own last edit could be on its way to the log
  and missing from the answer. She would send it again, and it would appear twice.

> **Common mistake:** telling the join as one paragraph. Number the steps: wait
> for the log, replay from it, then send the rest and go live in one step. Then
> the interviewer can see why there is no gap.

## Deep dive: store an edit before confirming it

A collaboration server crashes with 20,000 documents open.

```mermaid
sequenceDiagram
  participant B as Omar
  participant O as Old server
  participant L as Edit log
  participant N as New server
  B->>O: edit, base 43
  O->>L: append version 44, session Omar
  Note over O: crashes before the ack
  B->>N: join from 43
  N->>L: read the edits after 43
  L-->>N: 44, session Omar
  N-->>B: 44, session Omar
  Note over B: my edit is stored, so I do not send it again
```

Three things can go wrong, and each has its own repair:

1. **An edit was acknowledged and is gone.** The server had it only in memory. So store
   first, then acknowledge, then send it to the others. The log keeps copies on several
   machines and answers when most of them have it.
2. **An edit is there twice.** It was stored, but the crash came before the acknowledgement,
   so Omar's editor would send it again. So an editor joins first and looks for its own
   session in what it receives. It sends only one edit at a time, and joins whatever is typed
   meanwhile into the next one. Then there is one question: is my last edit in the log?
3. **The old server was only slow, and still writes.** Now two servers give out version 45.
   So the log refuses a second edit with the same document and version, and a new server
   begins by writing a takeover entry with the next version. The old one is refused. It
   stops and closes its connections.

- **What is left:** the old server notices only when it writes. If its people only read, they
  look at a text that no longer changes. So a server also has to close the documents that
  the router has moved away.
- **Cost:** each edit waits for storage. In our build that was 1.2 to 1.4 ms on one
  database, and a second machine adds a trip. When the disk pauses, every document on the
  server waits.

Thousands of editors reconnect at once. Each waits a random moment first, so the
new servers are not flooded. In our build 40,000 people were back on one other
server after ten seconds, and no edit was lost or stored twice. That server was
already running. The time to notice the crash comes on top.

## Deep dive: send edits in groups

- **What breaks:** a hundred people type at once, five keys a second each. That is 500 edits
  a second, and each goes to 99 others: 49,500 messages a second for one document. Our
  server could send them, but each phone would wake up 500 times a second.
- **Fix:** the server collects edits for 50 ms and sends each person one message
  with all of them. A person gets at most 20 messages a second, so the total is
  2,000. Cursors travel in the same messages.
- **Cost:** up to 50 ms of the 200 ms target. In our build 99% of the edits were
  seen within 70 ms. Collecting for 20 ms made that 22 ms, with 5,000 messages.

One slow phone must not hold the others back. Each connection has a limited
queue. When it fills, the server closes that connection, and the editor joins
again from the last version it has.

## Deep dive: keep 30 days of edits

Someone opens a laptop that has been offline for 60 days. The document has moved
on by 400,000 edits.

- **What breaks:** the server can move an old edit past newer ones only if it
  still has them. Keeping every edit forever makes the log grow without end.
- **Fix:** write a snapshot every 10,000 edits. Upload the file first, then change
  the document's pointer to it, and only to a higher version. Keep the edits for
  30 days. Past that, the server does not guess: it saves the person's text as a
  recovered copy beside the document and tells them.
- **Cost:** 30 days of edits per document, and a manual step for rare cases.

The limit is storage, not merging. With the edits still in the log, our build
brought someone back over 400,000 edits in half a second, because it joins them
into one change first. Moving the person's text past each edit took over two
seconds.

The snapshot interval is a choice too. A document with 10,000 edits after its
snapshot opened in 10 ms, and one with 100,000 in less than 100 ms. A shorter
interval writes the whole text more often and gains nothing that a reader sees.

Merging also has a limit that no method removes. Two people who rewrite one
sentence apart lose no letters, but the sentence may read badly. A person has to
fix it.

## Deep dive: move a document to its writers

Two reporters sit side by side in Tokyo. Their document was created in Virginia, and a
round trip between the two takes 162 ms.

```mermaid
sequenceDiagram
  participant E as Editors in Tokyo
  participant V as Virginia: server and log
  participant T as Tokyo: server and log
  V->>T: copy the edits, while everyone types
  Note over V: a last entry takes version 10,051. The log is closed
  V->>T: copy the edits since then, up to 10,050
  Note over T: open the document
  E->>V: edit
  V-->>E: refused, it lives in Tokyo now
  E->>T: join from 10,050, then the edit
```

- **What breaks:** each letter crosses the ocean and comes back to the next desk. In our
  build half of the letters took over 300 ms. That is more than one round trip, because an
  editor sends one edit at a time, and the next one waits.
- **Moving only the server does not help.** It must store an edit before it sends it on,
  and the log is still in Virginia. We measured 302 ms.
- **Fix:** move the server and the log together. Copy the edits while people type. Then
  write one last entry in the old log, with the next version. The old server needs that
  same version for its next edit, so it is refused. Copy the few edits that are left,
  open the document in Tokyo, and change the address that the router reads.
- **Also close it for readers.** The old server learns nothing from the log if nobody
  types there. The move has to tell it to drop its connections.
- **Cost:** a pause. In our build no log took an edit for about 0.7 seconds, and
  everyone was back after 1.6. Typing went on, and nothing was lost or stored twice. After
  the move, half of the letters took 28 ms again.
- **When to move:** when most of the edits have come from another region for some
  minutes, and not more than once an hour. Otherwise a document with two offices moves
  back and forth. This rule is our choice, and we did not build it.

Moving helps when the writers are in one place. With one in Tokyo and one in Virginia,
one of them is always far away. Each still sees their own typing at once.

### When a whole region is lost

The edits that were not copied out of the region are lost with it. There are two ways to copy
them to a second one:

- **After the acknowledgement.** Typing stays quick, and the last second or so can be lost.
- **Before it.** Nothing is lost, and each edit takes a round trip more. Pick a second region
  nearby.

So the promise "survives a crash" has to say which crash. [A shop in several
regions](multi-region.md) measures both.

> **Common mistake:** answering distance with "a server in each region". Say where the
> log is, and which server may give out the next version.

## Other designs that work

- **Lock a paragraph.** One person edits a block at a time. It is far simpler. Pick
  it for forms and wikis, not for live typing.
- **A CRDT.** Its copies merge in any order, so no server has to order the edits. Pick
  it when offline work is the main use, or when each region needs its own server.

In this design a document lives in one region at a time. An editor on another continent
types without delay, but waits longer to see others.

## Each target and the decision that meets it

| Target                                    | Decision                                        |
| ----------------------------------------- | ----------------------------------------------- |
| Own typing shows at once                  | The editor applies it before the server answers |
| Others in the region see it within 200 ms | One server per document, batches of 50 ms       |
| Every copy ends the same                  | One order for all edits, one merge rule         |
| An acknowledged edit survives a crash     | Stored on several machines before the ack       |
| Opening takes about a second              | A recent snapshot plus a short list of edits    |

> **Common mistake:** naming the targets at the start and never coming back to them.
> Before you finish, say which decision meets each one, like 200 ms and the 50 ms batch
> that uses part of it.

## Say it in a minute

"I make three promises: your typing shows at once, people near you see it within
200 ms, and an acknowledged edit is never lost. Every document has one server
that puts its edits in order. It moves a late edit past the ones it missed,
stores it on several machines, and only then acknowledges it. Opening loads a
snapshot and the edits after it. The server sends the last of those from memory
and goes live in the same step, so there is no gap. Offline edits wait in the
browser and go through the same rule on return. The busiest document sends one batch per person every
50 ms. If distant regions or long offline work mattered more, I would choose a
CRDT."

## Built and measured

We built the server and the syncing part of the editor, and measured them. We
did not build the router, the browser storage or several copies of the log. The
rule for bold is written and tested, but the server does not use it. The code,
the results and the guesses the numbers proved wrong are in the
[collaborative editor experiment](../../../../experiments/collaborative-editor/).

## Go further

[More on the collaborative editor](../further/collaborative-editor.md) adds bold and
headings, sets a limit on the size of a document, and shows what a CRDT would change.
