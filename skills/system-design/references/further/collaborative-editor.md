---
title: More on the collaborative editor
summary: Bold and headings, a limit on size, a document that moves to another region, and what changes when no single server puts the edits in order.
---

# More on the collaborative editor

The [lesson](../lessons/collaborative-editor.md) builds an editor for plain text, with one
server for each document. These parts go past its requirements. Read them when the
lesson is clear, or when an interviewer has time left.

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
  build half of the letters took over 300 ms.
- **Fix:** move the server and the log together. Moving only the server does not help, because it
  must store an edit before it sends it on.
- **Cost:** a pause. In our build no log took an edit for about 0.7 seconds. Typing went on, and
  nothing was lost or stored twice. After the move, half of the letters took 28 ms again.

The move has four steps:

1. Copy the edits while people type.
2. Write one last entry in the old log, with the next version. The old server needs that version for
   its next edit, so it is refused.
3. Copy the few edits that are left, and open the document in Tokyo.
4. Write the new address of this document in a list of moved documents. The router looks there before
   it uses the hash.

The old server learns nothing if nobody types there. So the move also tells it to close its
connections.

**When to move:** when most edits have come from another region for some minutes, and not more than
once an hour. This rule is our choice, and we did not build it. Moving helps only when the writers are
in one place.

## Deep dive: a whole region is lost

The edits that were not copied out of the region are lost with it. There are two ways to copy
them to a second one:

- **After the acknowledgement.** Typing stays quick, and the last second or so can be lost.
- **Before it.** Nothing is lost, and each edit takes a round trip more. Pick a second region
  nearby.

So the promise "survives a crash" has to say which crash. [A shop in several
regions](../lessons/multi-region.md) measures both.

> **Common mistake:** answering distance with "a server in each region". Say where the
> log is, and which server may give out the next version.

## Deep dive: what a CRDT would change

The newspaper opens offices on three continents. Each wants a server nearby, and no
one server should order the edits. That calls for the other family of methods. A
[CRDT](../concepts/crdts.md) is a data type whose copies can be merged in any order
and end the same.

In the lesson, Mila adds an "s" to "The flood" while Omar adds a full stop in the
same place. This is that moment with a CRDT:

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
  a recovered copy, as the lesson does for a laptop that was away for 60 days.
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

