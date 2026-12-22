---
title: Collaborative editor
summary: Type with a hundred people in one document, leave for two months, and see that every letter survives.
source: https://lab.rising.sh/practice/collaborative-editor/
started: 2026-12-12
question: collaborative-editor
status: done
lesson: Join the edits someone missed before you move theirs past them. Two months away then takes half a second to catch up.
---

## Brief

Up to a hundred people type in one document. Some lose their connection, keep
writing, and return later. Every copy must end the same, and an edit that was
acknowledged must survive a crash.

The [lesson](../../skills/system-design/references/lessons/collaborative-editor.md)
designs this with one server for each document, which puts its edits in order. The lesson was written before anything was
built, and its capacity figures were estimates. This experiment builds the server
and the editor's side of it, and checks each figure. It also compares the design
with a CRDT, the other common way to merge.

The text is real. Martin Kleppmann recorded
[every keystroke of a paper](https://github.com/automerge/automerge-perf) as it was
written: 259,778 of them, published under CC BY 4.0.

## Design

1. **One server orders a document's edits.** Each stored edit gets the next
   version number.
2. **An editor has one change on its way.** What its person types meanwhile is
   joined into one change that waits.
3. **The server moves a late change past the ones it missed.** The editor does the
   same with changes that arrive while its own wait.
4. **Stored, then acknowledged, then sent on.** Edits that arrive during one write
   go into the next one together.
5. **The log accepts each version of a document once.** A server that lost a document
   to another one cannot write over it.
6. **Others get edits in groups.** The server collects them for 50 ms.
7. **A snapshot every 1,000 edits.** Opening reads the last one and the edits after
   it.

## Build

`src/` is the service and the part of the editor that syncs:

- `change.ts`: a change to a text, and the rules that join two and move one past
  another. Both sides use it.
- `editor.ts` and `client.ts`: the editor's copy of a document, and its connection.
- `live-document.ts` and `documents.ts`: one open document, and all that a server
  holds.
- `log-writer.ts`, `store.ts` and `postgres-store.ts`: grouped writes to the log.
- `move.ts`: moves a document to a log in another region while people type.
- `history.ts` and `replay.ts`: what someone who returns has missed.
- `cursors.ts`: where the others are in the text.
- `format.ts`: what happens to bold text while others type in it. The tests check
  the rule with random edits. The server does not use it yet.
- `connection.ts`, `server.ts` and `main.ts`: the sockets and the process.

`src/crdt/` is the other way to merge, for the comparison. It needs no server:

- `run.ts`: what a run of typed characters is, and what one copy tells another.
- `order.ts`: the runs in the order of the text, and a fast way to find a position.
- `text.ts`: one copy. It edits, merges, and says what another copy misses.
- `wire.ts`: an update as bytes.

We did not build the router, sharing rules, storage in the browser or a screen to
type on. Snapshots are rows in Postgres here, not files in object storage.

`bun test` drives the server with real sockets and a log in memory. `bench/` replays
the paper's keystrokes through real editors.

```sh
cd experiments/collaborative-editor
bun test
bun run measure        # as root, on Linux with Postgres 18
bun run measure:crdt   # on any machine
```

## Measurements

The machine has 24 virtual CPUs (AMD EPYC 7B13) and 47 GB of memory: 8 CPUs for
the server, 8 for Postgres and 8 for the editors. The server is one process, and
it runs on one thread. Everything ran twice, on fresh machines of the same kind.
Where the runs differ, the text shows both, as "run 1 / run 2".

The machines are rented, and their disk pauses now and then. While it does, every
edit waits. So we measured the log and the number of people on a server a second
time, on other machines: once with Postgres on the disk, and once with Postgres in
memory, which shows the server alone.

| The lesson said, before the build | Measured |
| --- | --- |
| A server holds 50,000 connections | Right for 48,000, the most we tried. One process took 64,000 edits a second from them, until the disk paused |
| A hundred typists cause 49,500 messages a second | Right. It costs a quarter of one CPU |
| Batches of 50 ms cut them to 2,000 | Right. Batches of 20 ms cut them to 5,000 and show edits sooner |
| Others see an edit within 200 ms | Right. Half within 29 ms, 99% within 70 ms |
| Each edit waits a few milliseconds for storage | Less: 1.2 / 1.4 ms. But a pause of the disk took up to 0.7 s |
| A document needs a snapshot every 1,000 edits to open in a second | **Far too often.** 100,000 edits open in 0.09 s |
| Someone back after 60 days has missed 400,000 edits | They are up to date in half a second, if the log still has the edits. They take 46 MB in Postgres, for one document. |
| A CRDT costs extra data for each character | Right, and it is small: 1.5 times the text |
| An acknowledged edit survives a crash | Right |
| The log keeps an old server from writing | Right, but its readers are not told |

### Many documents

Three people type in each document. We raised the rate until 99% of the edits no
longer reached the others within 200 ms. This is the last rate that passed:

| People | Postgres | Edits a second | 99% seen within | CPUs of the server |
| --- | --- | --- | --- | --- |
| 48,000 | in memory | 64,000 / 64,001 | 194 / 185 ms | 0.99 / 1.01 |
| 48,000 | on the disk | 64,000 / 21,668 | 159 / 60 ms | 0.90 / 0.41 |
| 3,000 | in memory | 46,630 / 48,126 | 198 / 198 ms | 0.71 / 0.70 |
| 3,000 | on the disk | 43,443 / 49,351 | 194 / 83 ms | 0.70 / 0.77 |

![Edits a second that one server process keeps up with, with 48,000 people connected: 64,000 with Postgres in memory and 21,668 with Postgres on a rented disk. The target is 25,000.](charts/edits-per-second.svg)

With 48,000 people and no disk, the server stops at one full CPU, which is all that
one thread can use. At half that rate, 32,000 edits a second, 99% were seen within
61 ms. The server used 372 / 362 MB of memory at its limit.

On the disk, run 2 failed at 22,627 edits a second with the CPU less than half
busy. The log of that machine paused too, as the next table shows. If one person in
ten types, 50,000 people make 25,000 edits a second, so a disk like that one is too
slow on a bad day, and the server is not.

The rows with 3,000 people do not show a limit of the server. An editor has one edit
on its way and joins the keys that follow. So 3,000 people never send much more than
50,000 edits a second, however fast they type: the edits get larger. Nobody types
that fast anyway. It is 16 edits a second for each person.

### One document

A hundred people type five keys a second each. The server collects edits for a
set time before it sends them on:

| Collected for | Messages a second | Half of the edits seen within | 99% within | CPUs |
| --- | --- | --- | --- | --- |
| not at all | 49,873 | 1.7 ms | 3.2 ms | 0.23 |
| 20 ms | 4,972 | 12 ms | 22 ms | 0.09 |
| 50 ms | 1,996 | 29 ms | 68 ms | 0.08 |
| 100 ms | 1,000 | 55 ms | 103 ms | 0.07 |

These are from run 2. In run 1 the disk paused during the first row, and 99% of
its edits took 481 ms. The other rows agree.

Groups save CPU, but one process does not need them for a hundred people. They
help the hundred receivers more, because a phone gets 20 messages a second and not
500.

### The log

One write after another, from one process:

| Postgres | Edits in a write | Half within | 99% within | Longest | Pauses over 100 ms, in 150 s |
| --- | --- | --- | --- | --- | --- |
| on the disk | 1 | 1.2 / 1.4 ms | 1.8 / 1.9 ms | 34 / 44 ms | 0 / 0 |
| on the disk | 100 | 1.8 / 2.0 ms | 2.5 / 2.7 ms | 741 / 502 ms | 16 / 14 |
| in memory | 1 | 0.1 / 0.1 ms | 0.1 / 0.1 ms | 5.7 / 10.6 ms | 0 / 0 |
| in memory | 100 | 0.4 / 0.4 ms | 0.7 / 0.7 ms | 6.7 / 7.7 ms | 0 / 0 |

A hundred edits in one write take less than twice as long as one, so groups are
what makes the log fast enough. The pauses came only on the disk, and only when we
wrote a lot. A median hides them, and so does the 99% column.

### Opening and returning

The document is the paper, 105 KB of text. The table shows how long it takes to
open when the last snapshot is that many edits old:

| Edits since the snapshot | Time to open |
| --- | --- |
| 0 | 0.9 ms |
| 1,000 | 2 ms |
| 10,000 | 10 ms |
| 100,000 | 87 / 84 ms |
| 400,000 | 330 / 328 ms |

We then let someone return after 400,000 edits by others, with sentences of their
own. They had everything, and their own text was stored, after 540 / 489 ms. The
others on that server did not notice.

Joining the missed edits first is what makes this fast. Moving the sentences past
each edit takes 2.3 s and needs 4.5 MB. Joining the edits takes 0.14 / 0.11 s, the
move after it takes no measurable time, and the result is 0.19 MB.

### The same paper in a CRDT

We typed the paper in [Yjs](https://github.com/yjs/yjs) 13.6.33 too.

| | This design | Yjs |
| --- | --- | --- |
| The text, ready to open | 105 KB | 160 KB, or 311 KB in its first format |
| Time to open it | 0.3 ms | 11 / 13 ms |
| Every keystroke in a log | 2.7 MB | 6.3 MB |
| Sent to someone who missed 400,000 edits | 189 KB | 470 / 504 KB |
| Sent back by them | 3.7 KB | 4.5 / 4.7 KB |

Our log counts only the change in each edit, and not the columns beside it. The
Yjs state also holds what a copy needs to merge without a server, which our text
does not.

### A CRDT of our own

A library shows what a CRDT costs, and hides why. So we built one for plain text and
ran it beside Yjs. Two copies that were changed apart put their letters in the order
of FugueMax, from a [paper by Matthew Weidner and Martin
Kleppmann](https://arxiv.org/abs/2305.00583). The
[concept](../../skills/system-design/references/concepts/crdts.md) explains how it
works.

This part ran on a smaller machine, with an Intel i7-7700T of 2017, so its times do
not compare with the ones above. Yjs uses its first format here. Where two runs
differ, the text shows both.

| The paper, 259,778 keystrokes | Ours | Yjs |
| --- | --- | --- |
| Time to type all of it | 0.44 / 0.45 s | 1.26 / 1.37 s |
| Saved | 207 KB | 311 KB |
| Time to open what was saved | 22 / 21 ms | 12 ms |
| Every keystroke in a log | 4.4 MB | 6.3 MB |
| Memory of one open copy | 2.6 MB | 2.8 MB |
| Sent to someone who missed 400,000 edits | 339 KB | 502 KB |
| Time to merge those | 28 / 31 ms | 21 / 19 ms |

Ours is faster while someone types, and Yjs is faster when it opens or merges. Yjs
also does much more than plain text. With its second format it saves less than ours.

**Runs are what makes it small.** The copy keeps the names of 182,315 characters, and
77,463 of them are deleted. They fit in 12,387 runs. With a record for each character,
the saved paper would take 1,246 KB, six times as much.

**Two people who type apart.** Each makes that many edits, and then they meet. This is
what each side sends:

| Edits by each | Ours | Yjs | One ordered log |
| --- | --- | --- | --- |
| 1,000 | 1.2 KB | 1.4 KB | 1.0 KB |
| 10,000 | 11 KB | 16 KB | 7 KB |
| 100,000 | 97 KB | 143 KB | 59 KB |

Our copy merged the 100,000 in 8 ms, and Yjs in 5 ms.

**Words that mix.** Two people each write a word at the same spot while apart. We did
this 1,000 times and counted how often the letters of the two words were mixed:

| How they wrote | Ours | Yjs |
| --- | --- | --- |
| Forwards | 0 | 0 |
| Backwards, each letter in front of the last | 0 | 0 |
| Backwards, and the page was opened again for each letter | 0 | 621 |

Nobody writes a word like the last row. But people do add new items to the top of a
list, and open the page again between two of them. Yjs gives every opened page a new
author number, so it cannot tell that the items belong together. All copies still end
the same.

### When something fails

**A server dies** with 20,000 documents open and 40,000 people in them, who type
2,000 edits a second. A second server takes over. Half of the people were back
after 9.7 / 10.0 s, and all of them after 10.1 / 10.3 s. They typed 35,015 /
35,220 edits in all. None was missing, none was there twice, and all copies of a
document were the same. All 40,000 editors ran in one process, so part of those
ten seconds is their own work. The second server was already running and
the editors were told its address, so the time to notice a crash comes on top.

**One reader stops reading.** In a busy document the server closed the connection
after 4.2 / 4.9 s. The server's memory grew by 8 / 11 MB, and the others saw
edits as fast as before. In a quiet document nothing fills up, and the server
closed the connection when it had been silent for 30 s.

**A server freezes, and wakes up after another one took its documents.** In the
100 documents where someone still typed on the old server, its first write failed,
and it dropped everyone. In the 100 where people only read, all of them kept an
old copy, and nothing told them. No edit was lost or stored twice.

### Two people far from their document

Two reporters sit side by side in Tokyo, and their document lives in Virginia. One
types eight letters a second, and we measure when each letter shows for the other.
The bench adds a round trip of 162 ms, the median between Azure's East US and Japan
East over the 30 days to 30 July 2026, from Microsoft's "Azure network round-trip
latency statistics" (CC BY 4.0). Both runs were on one machine.

| Where the server and the log are | Half within | 99% within |
| --- | --- | --- |
| Both near the reporters | 28 / 28 ms | 80 / 52 ms |
| Both in Virginia | 301 / 301 ms | 400 / 399 ms |
| Server in Tokyo, log in Virginia | 302 / 302 ms | 400 / 399 ms |
| Both moved to Tokyo | 28 / 28 ms | 52 / 53 ms |

One crossing takes 162 ms, and the wait is longer than that. An editor has one edit on
its way at a time, so a letter also waits for the edit before it. Moving the server
alone gains nothing, because it sends an edit on only after the log has it.

So `move.ts` moves both, while people type. It copies the edits first. Then it takes
the next version in the old log, which refuses the old server from there on. It copies
the few edits that came meanwhile, and opens the new log. We moved 40 documents of
10,000 edits, with two people typing in each:

| | Half | Longest |
| --- | --- | --- |
| Copying, while everyone types | 561 / 561 ms | 1.1 / 1.1 s |
| No log takes an edit | 660 / 659 ms | 1.3 / 1.2 s |
| Everyone is back, from the moment the old log closed | 1.6 / 1.6 s | 2.1 / 2.1 s |

People went on typing during the move, and saw each other's words later. They typed
2,498 / 2,486 marks. None was missing, none was there twice, and the copies were the
same. No document stayed open in both places.

### What these numbers do not show

- The distance to Tokyo is a delay that we added, with no lost packets and no jitter.
  The bench told the editors the new address. We did not build the part that notices
  where people are, or the one that tells every router.
- There was one Postgres without copies. A log that waits for a second machine
  takes longer for each write.
- The server, Postgres and the editors shared one machine, so no message crossed a
  real network, and there was no TLS. Both cost more when there are many small
  messages.
- The disk is rented, and its pauses are part of the results above. A disk of your
  own may be better or worse.
- Everyone typed at an even pace. Real people pause, paste and delete.
- One person typed the paper. A text by many people has shorter runs, so a CRDT
  stores more for it.
- Our CRDT carries plain text, with no bold, undo or cursors. It trusts the bytes it
  gets: a server would have to check them first.

## Comparison

Both designs keep every letter. One server for each document gives smaller files,
a smaller return and a simple history: a numbered list of changes. It needs
routing, and a rule for a server that lost a document.

A CRDT needs neither. For this paper its extra data is 55 KB in Yjs and 102 KB in
ours. Opening and merging take milliseconds in both, so speed does not decide. Choose
it when
people work offline for long, or far from each other, or when you do not want a
server in the middle. Either way, an edit is safe only once it is stored.

## Lesson

1. Measure the server and its disk apart. The server was fast enough for two and a
   half times the edits we need. The disk stopped it at a third of that in one run of
   two, while the server's CPU was more than half idle.
2. Join edits before you move them. One pass over 400,000 edits replaced 400,000
   moves, and made two months away an ordinary return.
3. Choose the snapshot interval from what opening costs. At 1,000 edits we wrote
   a whole document to save a few milliseconds.
4. Send in groups for the receivers. The server carried 50,000 messages a second on
   a quarter of one CPU.
5. A log that refuses a second writer protects the data, and not the readers. Close
   the documents that moved away.
6. All copies can agree on a text that nobody wrote. Test what a merge does to whole
   words, and not only that the copies are equal.
7. Move the log with the server. A server near its writers waits for a log that is far
   away, and they see no difference.
