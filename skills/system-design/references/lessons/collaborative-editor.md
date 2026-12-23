---
title: Collaborative editor
summary: A hundred people type in one document, some of them offline. Every copy ends the same, and an acknowledged edit survives a crash.
---

# Worked example: a collaborative editor

## The problem

A newsroom writes a story in one shared document. Every reporter's words and
cursor show on the other screens while they write. Someone on a train can lose
their connection, keep writing, and join again later. The design works for any text, so we say
document where the newsroom says article.

- Scale: 1 billion documents, 2 million open at the busiest hour, up to 100
  editors on one, 5 edits a second from a steady typist.
- Out of scope: comments, images, sharing rules, version history for users.

Four questions change the design. Ask them, then state the answer you assume:

- **What do we promise about an edit?** Your own typing shows at once. People in
  your region see it within 200 ms. Once we acknowledge it, it survives a crash.
- **How long can someone stay offline?** Up to 30 days with a normal merge. After
  that we keep their text, but a person has to place it.
- **How many people type in one document?** Two or three, and up to 100 on a busy night.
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
- It carries 2 million open documents, and 100 people in one of them.

Arithmetic:

- A long document is 1 MB of text, so sending all of it for each letter is out of the question.
- 2 million open documents with 2 or 3 people each are about 5 million connections. One server of
  ours held 48,000, so we need about 100 servers.
- If one person in ten types five keys a second, all of them make 2.5 million edits a second. That
  is 25,000 for each server.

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

- **Document:** the title and its owner.
- **Edit:** one change to the text, made by one session.
- **Snapshot:** the full text at one moment, saved now and then. The document points to its latest
  one.
- **Session:** one open editor. A person with two tabs has two.
- **Cursor:** where a session is in the text. It is never stored.

## API

- `POST /docs` returns `201 {id}`.
- `GET /docs/{id}` returns the text.
- `WebSocket /docs/{id}/live` is a connection that stays open, so both sides can send at any
  moment. It carries edits and cursors both ways. The design below says what is in them.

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

Each edit has a version: 1, 2, 3, with no holes. The document service reads the latest snapshot,
applies the edits after it, and returns the text with its version.

**How often?** A small worker writes a snapshot every 10,000 edits. A document with 10,000 edits after its snapshot
opened in 10 ms, and one with 100,000 in less than 100 ms. More snapshots would gain nothing that a
reader sees.

## Design: one server for each document

**What breaks:** two people type in the same moment. If each of them reaches a different
server, each server puts its own edit first, and the two screens end with different texts.

**Fix:** somebody has to decide the order, so give every document one server.

```mermaid
flowchart LR
  E[Editors] <-->|WebSocket| LB[Router: one server per document]
  LB <--> C[Collaboration server]
  C -->|append| L[(Edit log)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class LB,C new
```

The router turns the document id into a server number, and the same id always gives the same number.
So everyone in a document meets on one server. That server gives each edit the next version number,
stores it, and sends it to everybody.

**Cost:** when that server stops, its documents stop too, until another one takes them. A deep dive
below shows how.

## Design: what the messages say

Mila has the text at version 41. She joins, and adds an "s":

```text
editor -> server   join   {session: "mila", fromVersion: 41}
editor -> server   edit   {base: 41, insert: "s", at: 9}
server -> editor   edits  [{version: 42, session: "mila", insert: "s", at: 9}]
```

- `fromVersion` says what she has, so the server can send what she missed.
- `base` is the last version she had seen when she typed. The next section needs it.
- Mila gets her own edit back, like everybody else. That tells her it is saved. We call this the
  acknowledgement, or ack.

## Design: move a late edit past the one it missed

Version 41 reads "The flood", nine characters. In the same moment Mila adds an "s" at 9, and Omar
adds a full stop at 9.

**What breaks:** put in one after the other as they are, they read "The flood.s".

**Fix:** the server moves the later one. Mila's edit arrives first and becomes version 42. Omar's
edit says `base: 41`, so the server knows that he had not seen 42. One letter was put in at or before
his place, so his place moves by one: insert at 10. That is stored as version 43.

This method is called operational transformation, or OT. See
[editing one document together](../concepts/real-time-collaboration.md).

**Cost:** two people who rewrite one sentence lose no letters, but the sentence may read badly. A
person has to fix that.

## Design: the screen that typed first

**What is missing:** on Omar's screen the full stop is already there, because his own typing shows at
once. Now version 42 arrives, an "s" at 9. His full stop is at 9 too. Which goes first?

**Fix:** one rule for every screen: the edit that the server has numbered goes first. His editor puts
the "s" before the full stop. Now both screens read "The floods."

## Design: split the edit log

**What breaks:** all documents together make 2.5 million edits a second. One database took 64,000 in a
good run, and 21,668 in a run where the disk paused.

**Fix:** split the log by document id. All edits of a document stay together, and no question needs two
documents. Plan with the bad run: about 120 databases.

**Cost:** more machines to look after. See [sharding](../concepts/sharding.md).

## Design: keep cursors out of the log

**What is missing:** Mila wants to see where Omar is writing. His cursor moves many times a
second, and nobody needs to know tomorrow where it was.

```mermaid
flowchart LR
  E[Editors] <-->|WebSocket| LB[Router: one server per document]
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

**Fix:** the editor keeps the edits that are not yet acknowledged in the browser's storage.

```mermaid
flowchart LR
  E[Editor] --> Q[(Browser storage: pending edits)]
  Q -->|on return: join, then edits| LB[Router: one server per document]
  LB <--> C[Collaboration server]
  C -->|append| L[(Edit log)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class Q new
```

Lena loses her connection at version 120 and keeps writing. When she returns, the others are at 400.
She joins from 120, receives 121 to 400, and sends her edits. The server moves them past what she
missed. It is the same rule as live typing, with a longer list.

The editor tells her the truth about her text: "Saved" only when every edit is acknowledged, and
"Saved on this device" until then.

**Cost:** the server must still have the edits she missed. We keep them for 30 days, and a deep dive
says what happens after that.

> **A good place to stop the first time.** The editor now does everything the requirements
> ask on a normal day. Close the page and say it aloud, or try the first questions of the
> [drill](../quizzes/collaborative-editor.md). Each deep dive below breaks one promise and repairs
> it. The four about a failing server are one story, so read those in order.

## Deep dive: the edit that falls between

An editor opens in two steps: it loads a snapshot with the edits after it, and then joins for the live
edits. While Mila connects, other people keep typing.

- **What breaks:** the server reads the missing edits from the log, and then adds Mila to the people
  who get live edits. An edit that is stored between the two never reaches her. Her copy is
  wrong from then on.
- **How she notices:** versions have no holes. If one is missing, her editor joins again.

Joining again repairs it, but the same gap can open the next time. It is better to close it.

## Deep dive: open and go live in one step

**Fix:** the server keeps the last few thousand edits of an open document in memory. It reads the
older ones from the log. Then, in one step, it sends the rest from memory and adds her.

```mermaid
sequenceDiagram
  participant A as Mila
  participant C as Collaboration server
  participant L as Edit log
  A->>C: join from 41
  C->>L: read the older edits
  L-->>C: 42 to 55
  C-->>A: 42 to 55
  Note over C: in one step: send 56 to 60 from memory, and add Mila
  C-->>A: 61, then live edits
```

**Cost:** some memory for each open document.

## Deep dive: store an edit before confirming it

A collaboration server crashes with 20,000 documents open.

- **What breaks:** it had confirmed edits that were only in its memory. They are gone.
- **Fix:** store first, then send the edit to everybody. The author's copy is the ack. The log keeps
  copies on several machines and answers when most of them have it.
- **Cost:** each edit waits for storage. In our build that was 1.2 to 1.4 ms on one
  database, and a second machine adds a trip.

## Deep dive: another server takes over

The next four parts are one story: a server fails, and nothing may be lost or stored twice. The crashed
server is gone, and its documents need a new one.

- **What breaks:** 40,000 people lose their connection. If all of them come back in the same moment,
  they can bring down the next server.
- **Fix:** the router checks each server every second. After three misses it gives that server's
  documents to the others, which read the log. Each editor waits a random moment before it joins.
- **Cost:** people type on their own for some seconds. We crashed a server with 40,000 people on it,
  and everyone was back on another one ten seconds later. Noticing the crash comes on top.

## Deep dive: an edit stored twice

Omar adds the word "again". The server stores it as version 44 and crashes before the ack.

- **What breaks:** his editor does not know that it was stored. It sends the edit again, and the text
  reads "again again".
- **Fix:** the editor joins first, and looks for its own session in what it receives.

```mermaid
sequenceDiagram
  participant B as Omar
  participant O as Old server
  participant L as Edit log
  participant N as New server
  B->>O: edit "again", base 43
  O->>L: append version 44, session Omar
  Note over O: crashes before the ack
  B->>N: join from 43
  N->>L: read the edits after 43
  L-->>N: 44, session Omar
  N-->>B: 44, session Omar
  Note over B: my edit is stored, so I do not send it again
```

An editor sends only one edit at a time. So there is only one question: is my last edit in the log?

- **Cost:** what he types meanwhile waits, and is joined into the next edit.

In our crash with 40,000 people, no edit was lost or stored twice.

## Deep dive: the line breaks, and the server runs on

Omar's connection breaks right after he sends an edit. He joins the same server again.

- **What breaks:** his edit is still on its way to the log. He does not find it, sends it again, and
  it is stored twice.
- **Fix:** a server that gets a join first waits until every edit it has received is stored.
- **Cost:** a join waits for one write.

## Deep dive: the old server still writes

The router moved a document because its server did not answer. That server was only slow.

- **What breaks:** two servers now give out version 45.
- **Fix:** the log refuses a second edit with the same document and version. A new server begins by
  writing an entry with the next version, which says "I took over". The old one is then refused at its
  next edit. It stops and closes its connections.
- **What is left:** if its people only read, the old server never writes and never notices. So it must
  also close the documents that the router has moved away.

## Deep dive: send edits in groups

- **What breaks:** a hundred people type at once, five keys a second each. That is 500 edits
  a second, and each goes to 99 others: 49,500 messages a second for one document. Our
  server could send them, but each phone would wake up 500 times a second.
- **Fix:** the server collects edits for 50 ms and sends each person one message
  with all of them. A person gets at most 20 messages a second, so the total is
  2,000. Cursors travel in the same messages.
- **Cost:** up to 50 ms of the 200 ms target. In our build 99% of the edits were
  seen within 70 ms. Collecting for 20 ms made that 22 ms, with 5,000 messages.

## Deep dive: one slow phone

- **What breaks:** a phone reads slower than the document changes. The messages for it pile up in the
  server's memory.
- **Fix:** each connection has a queue with a limit. When it is full, the server closes the
  connection, and the editor joins again from the last version it has.
- **Cost:** that person sees a short break, and nobody else does.

## Deep dive: keep 30 days of edits

Someone opens a laptop that has been offline for 60 days. The document has moved
on by 400,000 edits.

- **What breaks:** the server can move an old edit past newer ones only if it
  still has them. Keeping every edit forever makes the log grow without end.
- **Fix:** keep the edits for 30 days. Past that, the server does not guess: it saves the person's
  text as a recovered copy beside the document and tells them.
- **Cost:** 30 days of edits per document, and a manual step for rare cases.

The limit is storage, not merging. With the edits still in the log, our build brought someone back
over 400,000 edits in half a second, because it joins them into one change first.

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
headings, sets a limit on the size of a document, moves a document to another region, and shows what
a CRDT would change.
