---
title: Design a collaborative editor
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
- **Is the text plain?** The first version is. Bold and headings come after it, and
  one of the deep dives adds them.

## Functional requirements

- A person creates a document and opens it at its latest content.
- Several people type in one document, and each letter reaches the others' screens.
- An editor sees the names and cursors of the others.
- An editor works offline, and their changes merge when they return.

## Non-functional requirements

Each target is paired with the decision that meets it:

| Target                                    | Decision                                        |
| ----------------------------------------- | ----------------------------------------------- |
| Own typing shows at once                  | The editor applies it before the server answers |
| Others in the region see it within 200 ms | One server per document, batches of 50 ms       |
| Every copy ends the same                  | One order for all edits, one merge rule         |
| An acknowledged edit survives a crash     | Stored on several machines before the ack       |
| Opening takes about a second              | A recent snapshot plus a short list of edits    |

Arithmetic: 2 million open documents with 2 or 3 people each is about 5 million
connections. At 50,000 connections a server, that is 100 servers. If one person in
ten types five keys a second, each server takes 25,000 edits a second. In our build
one process held 48,000 people and took 64,000 edits a second from them. In a second
run the log paused and it took 21,668, below the 25,000 we need, so plan for fewer
people a server.

A document with 100 steady typists makes 500 edits a second. Sent one by one to
the other 99 people, that is 49,500 messages a second.

> **Common mistake:** listing the targets in one place and the decisions in
> another. Put each target next to the decision that meets it, like 200 ms next
> to the 50 ms batch that uses part of it.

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
- **Snapshot:** the full text at one version.
- **Session:** one open editor. A person with two tabs has two.
- **Cursor:** where a session is in the text. It is never stored.

## API

- `POST /docs` returns `201 {id}`.
- `GET /docs/{id}` returns `200 {content, version}`, `403` or `404`.
- `WebSocket /docs/{id}/live` carries these messages:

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

An editor has one edit on its way at a time. Whatever its person types meanwhile
is joined into one edit that waits. So an editor that reconnects has one
question: is my last edit in the log? The stored edits after its version answer
it, because each names its session. With several edits on their way, each would
also need a number of its own.

> **Common mistake:** naming a sync message without its fields. Write down what
> the editor sends to say "this is what I have": here, `fromVersion` in `join`
> and `base` in each `edit`.

## Design: open a snapshot and the edits after it

```mermaid
flowchart LR
  E[Editor] -->|GET /docs/id| D[Document service]
  D -->|text at version V| S[(Snapshot store)]
  D -->|edits after V| L[(Edit log)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class D,S,L new
```

The document service reads the latest snapshot, applies the edits after it, and
returns the text with its version. The snapshot store is object storage. The
edit log is a database split by document id. At the peak it takes 2.5 million edits
a second, about 290 MB. One Postgres took 64,000 a second in our build, so it is
about 40 databases, or one that is written in larger groups.

## Design: one server orders the edits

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

It rests on three rules: typing never waits for the server, each document has
one owner, and a fixed rule settles ties.

## Design: keep cursors out of the log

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

Both sides can be joined first. All that Lena typed becomes one edit, and the 280
edits she missed arrive as one edit too. Her editor then applies the rule once.
The server leaves Lena's own stored edits out of the join, because she looks for
them to learn what was saved.

The editor tells her the truth about her text: "Saved" only when every edit is
acknowledged, and "Saved on this device" until then.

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

- **What breaks:** an edit that was acknowledged but held only in memory is gone.
  An edit that was stored but not acknowledged is sent again and could appear
  twice. The old server may also be slow, not dead, and still write.
- **Fix:** store first, then acknowledge, then send to others. The log keeps
  copies on several machines and answers when most have it. An editor joins before
  it sends anything again, and finds its own session in the replay if the edit
  was stored. The log refuses a second edit with the same document and version.
  A new server first writes a takeover entry with the next version, so an old
  server that wakes up is the one refused. It stops and drops its sockets.
- **What the log cannot do:** an old server learns that it lost a document only
  when it writes. If nobody there types, its readers keep a copy that no longer
  changes, and nothing tells them. So a server must also close the documents that
  the router has moved away.
- **Cost:** each edit waits for storage. In our build that was 1.2 to 1.4 ms
  on one database, and waiting for a second machine adds a trip between them. Edits
  that arrive during a write go together in the next one. When the disk pauses,
  every document on the server waits for it.

Thousands of editors reconnect at once. Each waits a random moment first, so the
new servers are not flooded. In our build 40,000 people were back on one other
server after ten seconds, and no edit was lost or stored twice. That server was
already running. The time to notice the crash comes on top.

## Deep dive: send edits in groups

- **What breaks:** the 500 edits a second are easy to order. Sending them is more
  work: 49,500 messages a second, for one document. Our server could do that with
  a quarter of one CPU, over plain sockets on one machine. But each phone would
  wake up 500 times a second.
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

## Deep dive: bold is an edit with two ends

The text reads "The big flood". Mila makes "big flood" bold. At the same moment
Omar types "red" and a space before "flood". Is his word bold?

```mermaid
flowchart LR
  F["Bold from 4 to 13"] --> M[Move both ends past the insert]
  T["Insert 4 characters at 8"] --> M
  M --> B["Bold from 4 to 17: big red flood"]
  classDef new fill:#dbeafe,stroke:#2563eb
  class M new
```

- **What breaks:** a text insert has one position, and bold has two. If each
  screen decides for itself, "red" is bold for Mila and plain for Omar.
- **Fix:** bold is one more kind of edit: a start, an end, and on or off. The
  server gives it a version number like any other, and moves its two ends past
  the edits it missed. Then one rule settles what is inside. Text that someone
  else inserts within the range becomes bold. Text at either end stays as it is.
- **The other order needs a rule too.** If the server stores the bold first,
  Omar's insert arrives late and takes the mark of the range it lands in. Both
  orders end with the same text and the same bold.
- **Two people format the same words.** Bold and italic both stay. If one turns
  bold on and the other turns it off, the edit with the higher version wins on
  the words they share.
- **Cost:** every pair of edit kinds needs its own rule: text with text, text with
  format, format with format. Each new kind adds more pairs to write and test.

The inside rule is a choice about what people meant, not a fact.
[Peritext](https://www.inkandswitch.com/peritext/) argues for it: somebody who
makes a sentence bold wants all of it bold, including a word that arrives a moment
later.

A heading is different, because it belongs to a whole line.
[Quill](https://quilljs.com/docs/delta) stores it on the newline that ends the
line. Typing in the line then cannot split the heading, and two people who choose
different headings set one value, so the later one wins.

A list works the same way. Each line stores that it is a list item, and how far in it
is. The number in front of it is not stored. Each screen counts the lines, because
two people who each add an item after the third would otherwise both write "4".

We wrote the rule for bold and compared both orders on 20,000 random pairs of a
format and an edit, and on 20,000 pairs of formats. They always agreed. Our server
does not send formats yet, and we did not build headings or lists.

## Deep dive: set a limit on size

Someone pastes a 40 MB log file into the story.

- **What breaks:** the paste is one edit, and the server sends every edit to everyone.
  With 100 people that is 4 GB. Everything typed after it waits behind it, and the
  next person to open the story downloads it too.
- **Fix:** two limits, checked in the editor and again on the server. One edit carries
  at most 64 KB, so a larger paste is cut into several and other people's typing goes
  between them. A document holds at most 2 MB of text, about 300,000 words.
- **Refuse before the text appears.** The editor shows typing at once. If the server
  refuses an edit that is already on the screen, this copy differs from the others. So
  the editor checks first, refuses the paste and says why.
- **Two people offline can pass the limit together.** Each copy was under it, and the
  merged text is not. Keep all of it: we promised that no words are lost. Then accept
  only deletions until the document is small enough again.
- **Cost:** a limit that a few people will meet. Show it before they reach it.

Our server refuses a message over 4 MB. It does not limit the document, and it does not
cut a large paste. The two limits above are our choice. We did not measure them.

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
  build half of the letters took 301 ms, and 1 in 100 took 400 ms. That is more than one
  round trip, because an editor sends one edit at a time, and the next one waits.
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

A log in one region has another limit. If the whole region is lost, so are the edits
that were not copied out of it. Copy them to a second region after the acknowledgement,
and the last second or so can be lost. Wait for the copy before the acknowledgement, and
each edit takes a round trip more. For Virginia and Tokyo that is 162 ms, so pick a
second region nearby. The promise "survives a crash" has to say which crash.

Moving helps when the writers are in one place. With one in Tokyo and one in Virginia,
one of them is always far away. Each still sees their own typing at once.

> **Common mistake:** answering distance with "a server in each region". Say where the
> log is, and which server may give out the next version.

## Deep dive: what a CRDT would change

The newspaper opens offices on three continents. Each wants a server nearby, and no
one server should order the edits. That calls for the other family of methods. A
[CRDT](../concepts/crdts.md) is a data type whose copies can be merged in any order
and end the same.

```mermaid
flowchart LR
  D["d (id lena-8)"] --> S["s (id mila-0)<br/>after lena-8"]
  D --> P[". (id omar-0)<br/>after lena-8"]
  S --> R["One rule for a tie: by id<br/>The floods."]
  P --> R
  classDef new fill:#dbeafe,stroke:#2563eb
  class S,P,R new
```

- **Places become names.** Each character gets an id that never changes: who typed it,
  and a count of what they typed before. Mila's edit no longer says "insert at 9". It
  says "insert after lena-8". Nobody has to move it past other edits, because the name
  stays right wherever the character goes.
- **Two inserts after the same character** are put in order by their ids. Every copy
  has the same ids, so every copy chooses the same order. Whole words need more care,
  or two words typed at once mix their letters. An insert that also names the character
  on its right keeps them apart.
- **Cursors use the ids too.** "After lena-8" is still right when text is inserted
  before it. With a number, each screen has to move the cursor itself.
- **Deleted characters leave a mark.** Someone offline may still insert after a
  character that you deleted, so its id has to stay. A mark can go only when every copy
  has seen the deletion, and a laptop in a drawer has not.
- **Catching up is simpler.** Each copy sends a short summary of what it has, and the
  other sends what is missing. Getting an edit twice does no harm.

What it costs:

- **More data.** It is smaller than its reputation: a paper of 105 KB, typed with
  260,000 keystrokes, took 207 KB in the CRDT that we built and 160 KB in
  [Yjs](https://docs.yjs.dev/api/document-updates).
- **A longer return.** Someone who missed 400,000 edits got 339 KB from our CRDT. The
  server that orders the edits sent 189 KB.
- **The stored bytes belong to the library.** One day its format changes, and a laptop
  comes back with 30 days of work in the old one. Put a format number on every stored
  edit. Teach the servers to read the new format before any editor writes it, and to
  read the old one for longer than anyone may stay offline. Keep the old snapshot until
  the new one has been opened and compared. If an edit cannot be read, keep its text as
  a recovered copy, as with the 60 days above.
- **It does not replace the log.** An edit that only one machine has is lost with that
  machine, however well it merges.
- **It does not decide what people meant.** Two rewrites of one sentence still read
  badly. Access also needs a server: a copy that merges everything also merges the
  edit of someone who lost their access yesterday.

Pick a CRDT when offline work is the main use, or when each region needs its own
server. For one region with a server that is always there, one order is easier to
explain and to repair. Both were fast enough that nobody would notice: our CRDT opened
the paper in 21 ms. So decide on who must be able to work alone, and not on speed. Use
a library such as Yjs for real work. We built ours to see what is inside, and it
carries plain text only.

## Other designs that work

- **Lock a paragraph.** One person edits a block at a time. It is far simpler. Pick
  it for forms and wikis, not for live typing.
- **Save the whole document.** The last save wins and the other person's work is
  lost. It fails the main requirement.

In this design a document lives in one region at a time. An editor on another continent
types without delay, but waits longer to see others.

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
