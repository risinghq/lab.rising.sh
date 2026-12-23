---
title: Real-time collaboration
family: writers
summary: How many people edit one document at once without losing edits. Who puts the edits in order, how two at one place are joined, and when to say “saved”.
---

# Real-time collaboration

Mila and Omar write a headline together. It reads "The flood". At the same
moment Mila adds an "s" at the end and Omar adds a full stop there. Both screens
must end with the same text, and nothing the server has accepted may get lost.

## Edits, not documents

Sending the whole document on every keystroke loses the other person's change:
the last save wins. Send each edit as an operation instead:

```json
{ "doc": "d1", "base": 41, "session": "mila-7", "op": { "insert": "s", "at": 9 } }
```

- `base` names the version the edit was made against.
- `session` names the open editor that made it, so a resend can be recognised.

## One place orders a document's edits

Give each document one server at a time. The router picks it from a hash of the
document id, so everybody who has the document open is connected to the same
machine. It gives each edit the next version number. One order removes most of the
hard cases.

```mermaid
sequenceDiagram
  participant A as Mila
  participant S as Collaboration server
  participant DB as Operations table
  participant B as Omar
  A->>S: insert "s" at 9, base 41
  B->>S: insert "." at 9, base 41
  S->>DB: append version 42 (Mila)
  S-->>A: ack 42
  S-->>B: version 42
  Note over S: Omar's edit was made on 41. Transform it past 42: insert at 10.
  S->>DB: append version 43 (Omar)
  S-->>B: ack 43
  S-->>A: version 43
```

Both copies now read "The floods." The tie at one spot resolves by a fixed rule
(here, the earlier version goes first), the same on every machine.

## Two ways to merge

- **Operational transformation (OT).** The server orders edits and transforms
  each late edit against the ones it missed. Google Docs works this way. It
  needs a central sequencer, which the hash routing already gives.
- **[CRDTs](crdts.md).** Each character gets a unique id that never changes, so
  any copy can merge edits in any order. They suit offline and peer-to-peer
  editing. The cost is metadata: the ids of deleted characters stay until
  every copy has seen the delete.

## Stored before acknowledged

The server appends each edit to the operations table, then acknowledges and
broadcasts it. If it crashes before the append, the client never got an ack
and resends. If it crashes after, the edit is safe, but the client does not
know that. Two methods stop it from being stored twice:

- **One edit on its way.** The client sends its next edit only after the last one
  is acknowledged, and joins what is typed meanwhile into one. After a reconnect
  it reads the edits it missed. If its own session is among them, its edit was
  stored.
- **A sequence number.** Each client numbers its edits. The server tracks the last
  number it stored for each client and acknowledges a duplicate without storing
  it. Then a client can have many edits on their way.

When a server dies, the hash moves the document to another server, which loads
it from storage. A slow old owner might still try to write, so the append is
conditional on `(doc, version)` being unused. The second write of version 44
fails, and the old owner learns that it lost the document. Until it writes, it
does not know, so a server must also close the documents that the hash has moved
away.

## Catching up

A client that reconnects says `fromVersion: 41`. The server sends every stored
edit after 41, then live ones. An edit stored between those two steps would be
lost, so the server sends the last edits from memory and adds the client in one
step. A snapshot every 10,000 versions keeps the replay short: our build opened a
document with that many edits after its snapshot in 10 ms.

## Offline edits

Lena writes on a train with no signal. Her copy is at version 120, and the others
reach 400. When she is back, the server transforms her edits against 121 to 400,
and her editor transforms those against her pending edits. Each side can first be
joined into one edit, so the rule runs once and not once for each pair.

That works only if history back to 120 still exists. Keep the operation log, or
enough CRDT history, for the longest offline window you allow, and force a
reload past it.

## In the interview

Say who orders the edits, and what a client does after a lost connection. "One
server owns the document and gives each edit a version. It stores the edit before
it confirms it. A client that comes back sends its last version and gets
everything after it."
