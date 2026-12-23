---
title: Editing one document together
family: writers
summary: How many people edit one document at once without losing edits. Who puts the edits in order, how two at one place are joined, and when to say “saved”.
---

# Editing one document together

Mila and Omar write a headline together. It reads "The flood". At the same
moment Mila adds an "s" at the end and Omar adds a full stop there. Both screens
must end with the same text, and nothing the server has accepted may get lost.

This is an advanced idea. If you have not read the [chat lesson](../lessons/chat.md), start there.

## Send edits, not documents

If each editor sends the whole document, the last one to save wins, and the other change is lost. So
send only what changed:

```json
{ "base": 41, "editor": "mila-7", "op": { "insert": "s", "at": 9 } }
```

- `base` says which version Mila had on her screen.
- `editor` names the open window that made the edit, so the window can find its own edits later.
- `op` is the change itself: an "s" at place 9.

## One server puts the edits in order

Give each document one server at a time. The load balancer picks it from a hash of the document's id, so
everybody who has the document open is connected to the same machine. It gives each edit the next version
number.

## Move the later edit

Mila and Omar both type at place 9, and both have version 41:

```mermaid
sequenceDiagram
  participant A as Mila
  participant S as Server
  participant B as Omar
  A->>S: insert "s" at 9, base 41
  B->>S: insert "." at 9, base 41
  Note over S: Mila first: version 42
  S-->>B: version 42
  Note over S: Omar's edit moves to place 10: version 43
  S-->>A: version 43
```

Omar's edit said place 9. Mila's "s" is there now, so the server changes his 9 to 10. Both screens read
"The floods."

To adjust a late edit to the ones it missed is called operational transformation, or OT. Google Docs
works this way.

## Store an edit before you confirm it

The server writes each edit to a table. Then it tells its author "stored", and sends the edit to
the others. The editor may show "saved" only after that answer.

**What breaks:** the server stores the edit and crashes before it answers. The editor sends the edit
again, and the letter is there twice.

**Fix:** the editor sends one edit at a time, and collects what is typed meanwhile for the next one. After
a break it first reads the edits it missed. If its own is among them, it was stored.

## Come back after a break

An editor that connects again says "I have version 41". The server sends every
edit after 41, and then the new ones.

A document with a million edits would take long to open that way. So the server saves the whole text now
and then, for example every 10,000 versions, and an editor starts from there.

> **A good place to stop the first time.** One server orders the edits, stores them, and sends what
> somebody missed. That is a complete answer for people who are online.

## When the server dies

The load balancer gives the document to another server, which reads it from the table.

**What breaks:** the old server was only slow. It wakes up and writes version 44, and the new one writes
version 44 too.

**Fix:** the table accepts each version of a document once. The second write fails, and the old server
learns that the document is no longer its own.

## Days without a connection

Lena writes on a train without a signal. Her copy is at version 120, and the others
reach 400. When she is back, the server adjusts her edits to the 280 she missed, by the same rule.

That works only if the edits after 120 are still stored. So decide how long somebody may be away, and
keep the edits for that time. The [collaborative editor lesson](../lessons/collaborative-editor.md) shows
how it is done.

**Without a server in the middle,** nobody can put the edits in order. Then each letter needs a name that
never changes. That is a [CRDT](crdts.md).

## In the interview

Say who orders the edits, and what a client does after a lost connection. "One
server owns the document and gives each edit a version. It stores the edit before
it confirms it. A client that comes back sends its last version and gets
everything after it."
