---
title: Merging without a server (CRDTs)
family: writers
summary: How two copies that were changed apart become the same text with no server to order the edits, what that costs, and when it is worth it.
---

# Merging without a server (CRDTs)

Mila and Omar both have the headline "The flood". They lose their connection.
Mila adds an "s" at the end, and Omar adds a full stop there. Later their laptops
meet, with no server between them. Both must show the same text, and both letters
must be in it. You can [try it yourself](#try-it) at the end of this page.

This is an advanced idea. If you have not read the [chat lesson](../lessons/chat.md), start there.

A CRDT is data that is built for this. Its copies can take each other's updates in
any order, and even twice, and they still end the same. The letters stand for
conflict-free replicated data type. We [built one for text](../../../../experiments/collaborative-editor/)
and measured it, so the numbers below are ours unless a source is named.

## Give every letter a name

"Insert at position 9" goes wrong as soon as someone else types before position 9.
So each letter gets a name that never changes: who typed it, and how many letters
they had typed before, counting from 0. Lena wrote "The flood". That is nine letters with
the space, so its last one is `lena-8`.

An insert then says "after `lena-8`". It means the same place on every copy, whatever else
was typed in between.

## Two inserts at one place

Mila adds an "s" and Omar a full stop, and both name the same letter on their left:

```text
mila-0  "s"  after lena-8
omar-0  "."  after lena-8
```

Which goes first? One fixed rule decides, for example the author whose name sorts first. Every copy
sees the same two names and applies the same rule, so every copy reads "The floods."

```mermaid
flowchart LR
  D["d<br/>lena-8"] --> S["s<br/>mila-0"]
  D --> P[".<br/>omar-0"]
  S --> T["Tie: the lower<br/>author goes first"]
  P --> T
  T --> R["The floods."]
```

## A deleted letter leaves its name

Omar deletes the "d". Lena is offline and types after it. Her insert names `lena-8`,
so that name must still have a place. The letter can go, but the name stays. This is
called a tombstone.

It can be removed only when every copy has seen the deletion. With a laptop
in a drawer, nobody can know that. So most systems keep them all.

## What a CRDT does not do

- **It does not keep data safe.** An edit that only one laptop has is lost with
  that laptop.
- **It does not know what people meant.** If two people correct the same wrong word,
  the text has both corrections.
- **It does not keep rules about the whole.** Two copies can each sell the last seat.
  Both are correct alone, and the merge has sold it twice. That needs one place that
  decides, as in [atomic check and set](atomic-check-and-set.md).

## When to choose one

Choose a CRDT when offline work is the main use, or when copies must merge without your server.

With one server that is always there, let it
[put the edits in order](real-time-collaboration.md). It stores less, and the history
is a numbered list.

> **A good place to stop the first time.** You know what a CRDT is, what it cannot do and when to take
> one. The rest is about building one.

## Simpler data needs less

You do not need names for every letter when the data is not a text:

- **Last write wins.** Keep the value with the latest time. The other one is lost, so use it for a title
  and never for a balance.
- **A set that only grows.** The merge is everything that is in either copy.
- **A count for each author.** Each author adds only to their own number, and the total is the sum. So two
  people who add one at the same moment never change the same number.

## What the names cost

A name for each letter sounds expensive. But people type in runs: forty letters by
one author, one after the other. One record can hold all of them with one name. It is cut in two when
someone types in the middle.

Martin Kleppmann recorded every keystroke while he wrote a paper. The finished text is 105 KB. Our CRDT
needs 207 KB for it, with the names of 77,463 deleted letters.

## Send what the other copy misses

Each copy can say in a few bytes what it has: "400 letters of Lena, 12 of Mila". This
is called a version vector. The other copy answers with everything after those counts, and
with the deletions.

## Keep words together

Mila writes "milk" and Omar writes "eggs" at the same spot. Both copies could agree on "meiglgks",
which is the same text everywhere and no use to anyone.

When people type forwards, the letter on the left is enough: the "i" of "milk" belongs after Mila's "m",
and nothing of Omar's comes between. Someone who adds each letter in front of the last one breaks this,
because then all their letters name the same place. So an insert also names the letter on its right. The
[Fugue paper](https://arxiv.org/abs/2305.00583) shows which older methods mix words, and gives a rule that
avoids it.

## In the interview

Say who puts the edits in order. Most products have a server that can. "All edits
pass through my server, so it orders them and I need no CRDT. I would take one if
offline work were the main use, or if copies had to merge without my server."
