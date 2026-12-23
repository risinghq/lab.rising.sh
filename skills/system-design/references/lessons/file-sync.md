---
title: File sync
summary: Keep one folder the same on a laptop, a phone and a colleague's computer, send only the parts an edit changed, and never lose a file to a conflict or a delete.
---

# Worked example: file sync

## The problem

A person keeps a folder on several devices, and some folders are shared with
colleagues. A change on one device shows on the others within seconds.
Devices work offline and catch up when they connect.

- Scale: 50 million people, 10 million devices online at once, 20 GB in a
  typical folder, any version back for 30 days.
- Out of scope: editing a document together in real time, search inside
  files, billing.

Four questions change the design. Ask them, then state the answer you assume:

- **How large are the files?** From a note of a few bytes to a video of
  50 GB. Most files are small.
- **How fast must a change show?** Within seconds on a device that is online.
- **Do people edit offline?** Yes, on a train or a flight. Two people can
  change one file apart.
- **How far back must a file come back?** 30 days, for any file, also after a
  delete.

## Functional requirements

- Upload a change from one device and show it on the others.
- Work offline and catch up on connect.
- Share a folder with other people.
- Bring back a deleted file or an older version.

## Non-functional requirements

- A change shows on the other devices within seconds.
- A small edit to a large file does not resend the file.
- A saved file is never lost, not to a conflict and not to a delete.

The arithmetic:

- 50 million folders × 20 GB = **1 exabyte**, a million terabytes.
- 10 million devices asking "anything new?" every 5 seconds is **2 million
  requests a second**, and nearly every answer is "nothing".
- A 100 Mbit/s link carries about 12 MB a second. A 1 GB file takes over a
  minute to resend, so an edit must send far less.

## Core entities

```mermaid
erDiagram
  FOLDER ||--o{ FILE : holds
  FOLDER ||--o{ CHANGE : "numbered log"
  FILE ||--o{ VERSION : "one per save"
  VERSION }o--o{ PART : lists
  FILE {
    string path
  }
  VERSION {
    int number
    bool deleted
    time at
  }
  PART {
    string sha256
    bytes data
  }
  CHANGE {
    int cursor
    string path
    int version
  }
```

- **Part**: a piece of a file, so that a small edit sends one piece and not 1 GB. The first design
  below shows how it gets its name.
- **Member**: a person, a folder, and whether they may read or write. Each call
  checks it.
- **Version**: a path's list of part names, or a mark that the file was
  deleted. A new save is a new list.
- **Change**: one line of a folder's log, such as "line 41: plan.xlsx is now at version 2". It
  tells the other devices what they missed.

## API

- `POST /parts/missing`: a list of part names. Returns the ones the server
  lacks, each with an address to send it to.
- `PUT /parts/NAME`: one part's bytes. They go straight to object storage. The address that `missing`
  returned is signed: it allows this one upload, for a short time.
- `POST /files`: the path, the version the device started from and the list. An old list brings back a
  deleted file or an older version.
- `GET /folders/ID/changes?after=N`: the folder's log after line N.

## Design: sending a changed file

The device cuts a changed file into parts and gives each part a name. The name is a hash of
its bytes, SHA-256: a long number worked out from the content. Equal parts get equal names,
and a changed part gets a new one.

1. The device sends the names, and the server answers with the ones it lacks.
2. The device uploads only those parts.
3. The device sends the new list of names. That list is the new version.

The server accepts a list only when all its parts are stored, so nobody fetches
a version with holes.

```mermaid
flowchart LR
  A[Laptop] -->|missing parts| O[(Object storage)]
  A -->|new list| M[File service]
  M --> L[(Versions and change log)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class O,M,L new
```

## Design: cut where the content says

Cutting every 4 MB is the obvious way. **What breaks:** add one word at the start, and every
byte after it moves along. Each part now holds other bytes and gets a new name, so the whole
file goes up again.

Here is a small file, cut every four letters. We add an "X" at the start:

```text
before   ABCD | EFGH | IJKL
after    XABC | DEFG | HIJK | L      every part is new
```

**Fix:** let the content decide where a part ends. Suppose the rule is "cut after D and after
H":

```text
before   ABCD  | EFGH | IJKL
after    XABCD | EFGH | IJKL         one part is new
```

The cuts moved along with the text, so only the part with the "X" is new.

We tested both ways on a 95 MB file, with an edit of five bytes:

| Edit                  | Cut every 4 MB | Cut by content |
| --------------------- | -------------- | -------------- |
| Added at the start    | 95 MB          | 19 KB          |
| Added in the middle   | 51 MB          | 35 KB          |
| Changed in the middle | 4 MB           | 35 KB          |

## Design: a rule that works for any file

**What is missing:** not every file has a D or an H.

**Fix:** at every byte, the device works out a number from the last 32 bytes. The number looks random,
and the device cuts where it is very small. The rule is set so that a part has 64 KB on average, and
never less than 16 KB. A number that moves along the file like this is called a rolling hash.

**Cost:** the device reads the whole file to find the cuts. One core does that ten times
faster than our link can send.

## Design: the other devices learn of it

**What is missing:** the phone does not know that the laptop saved something. If every
device asks every 5 seconds, that is the 2 million requests a second from the start.

```mermaid
flowchart LR
  M[File service] -->|folder changed| N[Notify servers]
  N -->|ask now| B[Phone]
  B -->|changes after line N| M
  B -->|parts it lacks| O[(Object storage)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class N new
```

Each device keeps a connection open to a notify server. When a folder changes,
the server sends a short note: "ask now". The device remembers the last line of the change log
that it saw. It asks for the lines after that one, and fetches the parts it lacks.

The note may be lost. So the device also asks when it reconnects after a flight, and every few
minutes. A lost note then delays a change and never hides it.

> **A good place to stop the first time.** A change now travels from one device to the others.
> Try the first three questions of the [drill](../quizzes/file-sync.md). The deep dives below keep files safe and choose the size of a part.

## Deep dive: two people change one file apart

Ana and Ben share a spreadsheet and change it on two flights. Ana lands first, and her edit
becomes version 2. Then Ben lands.

- **What breaks:** if the later save wins, Ben overwrites hours of Ana's work, and neither is
  told.
- **Fix:** each upload names the version it started from. Ben's says "from version 1", while the
  file is at 2, so the server sees the conflict. It keeps both, and saves Ben's beside the file
  as `plan (Ben's laptop).xlsx`.
- **Cost:** a person must put the two together. The service cannot read the meaning of a
  spreadsheet, so it does not guess.

## Deep dive: a program deletes every file

A virus on Ana's laptop deletes the whole folder. The laptop does what it always does, and sends
the change to every other device.

- **What breaks:** the files are gone everywhere within seconds. Sync is not a backup.
- **Fix:** a delete is a new version that says "deleted". The list before it still exists, so a
  restore writes that old list again as the newest version. A job frees a part when the
  current version does not use it, and no version replaced in the last 30 days does.
- **Cost:** storage for the old versions. It is small, because they share most parts with the
  new ones. Nine releases of a source folder took 866 MB as full copies, and 243 MB as parts.

## Deep dive: most files are small

A real folder is not one large file. In the source code of CPython, 93% of the 4,545 files are
under 64 KB. A small file is only one part or a few, so most of it goes up when it changes.

We replayed eight updates of that folder:

| Way to send                   | Bytes sent |
| ----------------------------- | ---------- |
| Every file                    | 771 MB     |
| Only the changed files, whole | 196 MB     |
| Only the changed parts        | 149 MB     |

Sending only the changed files did most of the saving, and the cuts saved a quarter more. The
cuts matter for a large file that gains or loses bytes in the middle. In a database file, bytes
are overwritten in place and nothing moves, so equal cuts do nearly as well.

## Deep dive: the size of a part

Smaller parts resend less after an edit. But each part is a line in a list and a row in a
table, so smaller parts also mean more to keep track of.

| Average part | Sent over eight updates | Rows for one exabyte |
| ------------ | ----------------------- | -------------------- |
| 16 KB        | 94 MB                   | 61 trillion          |
| 64 KB        | 149 MB                  | 15 trillion          |
| 4 MB         | 196 MB                  | 240 billion          |

There is no best size for everyone.
[Dropbox](https://docs.dropboxapi.com/dropbox-api/docs/technical-reference/content-hash) cuts
files into 4 MB blocks. Measure the files you hold, and say in an interview what you trade.

## Other designs that work

- **The way of rsync.** The receiver sends a hash of each block it has, and the sender looks for
  those blocks anywhere in its own file. It needs no stored parts, but both sides read the whole
  file at each sync.
- **Diffs between versions.** Keep the first version whole and each later one
  as a diff. It stores little, and restoring an old version replays every diff
  before it.
- **A shared part store across accounts.** It saves more space, and it lets a
  stranger test whether a file exists. Share parts within an account.

## Say it in a minute

"50 million folders of 20 GB is an exabyte, and asking every 5 seconds is 2
million requests a second. So each device keeps a line open, gets a note that
its folder changed, and asks for the log after the last number it knows. A
file is a list of parts named by their hash. The device cuts where a rolling
hash says, so five bytes added at the start of a 95 MB file sent 19 KB, and with
4 MB blocks the whole file. Two edits from the same version are both kept, the second as a
conflicted copy. A delete is a version, so the file can come back."

Now close the page and say it yourself.

## Built and measured

We built the parts, the content cuts and a folder that keeps versions,
conflicts and deletes, and replayed nine real releases of CPython's source
through it. The code, the results and the guesses the numbers proved wrong are
in the [file sync experiment](../../../../experiments/file-sync/).
