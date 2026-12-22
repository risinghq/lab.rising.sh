---
title: CRDTs
family: writers
summary: How two copies that were changed apart become the same text with no server to order the edits, what that costs, and when it is worth it.
---

# CRDTs

Mila and Omar both have the headline "The flood". They lose their connection.
Mila adds an "s" at the end, and Omar adds a full stop there. Later their laptops
meet, with no server between them. Both must show the same text, and both letters
must be in it.

A CRDT is data that is built for this. Its copies can take each other's updates in
any order, and twice, and they still end the same. The letters stand for
conflict-free replicated data type. We [built one for text](../../../../experiments/collaborative-editor/)
and measured it, so the numbers below are ours unless a source is named.

## Give every letter a name

"Insert at position 9" goes wrong as soon as someone else types before position 9.
So each letter gets a name that never changes: who typed it, and how many letters
they had typed before. Lena wrote "The flood", so its last letter is `lena-8`.

An insert names the letters on both sides of it:

```text
mila-0  "s"  left: lena-8  right: nothing
omar-0  "."  left: lena-8  right: nothing
```

Both inserts name the same place. Every copy sees the same two names and applies the
same rule to them, so every copy chooses the same order: "The floods."

```mermaid
flowchart LR
  D["d<br/>lena-8"] --> S["s<br/>mila-0"]
  D --> P[".<br/>omar-0"]
  S --> T["Tie: the lower<br/>author goes first"]
  P --> T
  T --> R["The floods."]
```

## Keep words together

A rule for single letters is not enough. Mila writes "milk" and Omar writes "eggs"
at the same spot. Both copies could agree on "meiglgks", which is the same text
everywhere and no use to anyone.

- **Typing forwards is safe** when each letter names the one on its left. The "i" of
  "milk" stands after Mila's "m", so nothing of Omar's comes between them.
- **Adding in front is harder.** A new item at the top of a list has the edge of the
  list on its left, and so do everyone's other new items. Only the right side tells
  which ones belong together. That is why an insert names both sides.

The [Fugue paper](https://arxiv.org/abs/2305.00583) by Matthew Weidner and Martin
Kleppmann found older methods that mix words in one case or the other, and gives a
rule that mixes as little as any rule can. We built that rule, FugueMax. Then we let two people
write a word at one spot, 1,000 times:

| How the words were written | Ours | Yjs 13.6.33 |
| --- | --- | --- |
| Forwards | 0 mixed | 0 mixed |
| Backwards | 0 mixed | 0 mixed |
| Backwards, and the page was opened again before each letter | 0 mixed | 621 mixed |

[Yjs](https://github.com/yjs/yjs) takes a new author number each time a page is
opened. When two people are apart, each adds items to the top of a list, and each opens
the page more than once, their items can end up mixed. All copies still agree, and most
documents never meet this case.

## A deleted letter leaves its name

Omar deletes the "d". Lena is offline and types after it. Her insert names `lena-8`,
so that name must still have a place. The letter can go, but the name stays. This is
called a tombstone.

A tombstone can be removed only when every copy has seen the deletion. With a laptop
in a drawer, nobody can know that. So most systems keep them all and make them small.

## Store runs, not letters

A name for each letter sounds expensive. But people type in runs: forty letters by
one author, one after the other. One record can hold all of them, with one name, and
is cut in two when someone types in the middle. Deleted runs keep only a length.

Martin Kleppmann recorded every keystroke of a paper, 259,778 of them. The finished
text is 105 KB, and 77,463 deleted letters left their names behind.

| What is stored | Size |
| --- | --- |
| The text alone | 105 KB |
| Our CRDT, with one record for each run | 207 KB |
| Our CRDT, if each letter had its own record | 1,246 KB |
| Yjs, in its first format | 311 KB |
| Yjs, in its second format, which packs tighter | 160 KB |

Finding a place is the other cost. Position 60,000 is somewhere in a list of 12,387
runs. A count of the visible letters in each block of runs finds it without reading
them all. All keystrokes together then take 0.44 s, and opening the saved paper
takes 21 ms.

## Send what the other copy misses

Each copy can say in a few bytes what it has: "400 letters of Lena, 12 of Mila". This
is a version vector. The other copy answers with the letters after those counts, and
with the deletions. An update that arrives twice is skipped, because its names
are known. One that arrives too early waits for the letters it names.

After 400,000 edits by others, our CRDT sent 339 KB to the copy that came back. One
server that had put the edits in order sent 189 KB for the same absence.

## Not only text

A value needs less than a text does. Three simple types cover most of an application:

- **Last write wins.** Keep the value with the latest time, and break a tie by a fixed
  rule. The other write is lost, so use it where that is acceptable, such as a title.
- **A set that only grows.** The merge is everything that is in either copy. A
  deletion needs a mark of its own, and a rule for when both happen.
- **A count for each author.** The total is the sum. Two copies that add one at the
  same moment never write the same count.

The account on this site works like this. Two browsers can practise offline. Each step
of an answer takes its last write, stars are a set that only grows, and a deletion
always wins. The merge gives the same result in any order, so a browser can send
everything again after a failure.

## What a CRDT does not do

- **It does not keep data safe.** An edit that only one laptop has is lost with
  that laptop.
- **It does not know what people meant.** If two people correct the same wrong word,
  the text has both corrections.
- **It does not keep rules about the whole.** Two copies can each sell the last seat.
  Both are correct alone, and the merge has sold it twice. That needs one place that
  decides, as in [atomic check and set](atomic-check-and-set.md).
- **It does not check who may write.** A copy that takes every update also takes one
  from someone who lost their access yesterday.

## When to choose one

Choose a CRDT when people work offline for long, when copies talk to each other
directly, or when each region must accept writes on its own.

With one server that is always there, let it
[put the edits in order](real-time-collaboration.md). It stores less and the history
is a numbered list. [Figma](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/)
did this for drawings: it took the idea of "last write wins" for each property from
CRDTs, and left the rest out because its server decides.

There is a middle way. [Eg-walker](https://arxiv.org/abs/2409.14252), by Joseph Gentle
and Martin Kleppmann, stores plain positions and which edits each one had seen. It
builds the names only while it merges edits made at the same time, then drops
them. We have not built that one.

## In the interview

Say who puts the edits in order. Most products have a server that can. "All edits
pass through my server, so it orders them and I need no CRDT. I would take one if
people edit offline for days, or if several regions accept writes."
