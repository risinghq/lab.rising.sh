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

- **How large are the files?** From a note of a few bytes to a disk image of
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

- 50 million folders × 20 GB = **1 exabyte**, before any copy is shared.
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

- **Part**: a piece of a file, so that a small edit sends one piece and not 1 GB. Its name
  is worked out from its bytes with a hash, SHA-256, so equal pieces get equal names. It never
  changes, so it is stored once in an account, for every version and file that has it.
- **Member**: a person, a folder, and whether they may read or write. Each call
  checks it.
- **Version**: a path's list of part names, or a mark that the file was
  deleted. A new save is a new list.
- **Change**: one line of a folder's log. A device keeps the last number it
  saw and asks for every line after it.

## API

- `POST /parts/missing`: a list of part names. Returns the ones the server
  lacks.
- `PUT /parts/NAME`: one part's bytes, sent straight to object storage.
- `POST /files`: the path, the version the device started from and the list.
- `GET /changes?after=N`: the folder's log after line N.

## Design: sending a changed file

The device cuts each changed file into parts, names each part by its hash, and
asks which names the server lacks. It uploads those, then writes the new list.
The server accepts a list only when all its parts are stored, so nobody fetches
a version with holes.

```mermaid
flowchart LR
  A[Laptop] -->|missing parts| O[(Object storage)]
  A -->|new list| M[Metadata service]
  M --> L[(Versions and change log)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class O,M,L new
```

### Where to cut

Cutting every 4 MB is the obvious way. Add one word at the start, and every
byte after it moves. Every part then holds new bytes and gets a new name, so
the whole file goes up again.

Cut where the content says instead. The device keeps a rolling hash of the
last 32 bytes, a number that is cheap to update as each byte comes in. It ends a part
where that number falls below a threshold. The numbers are as good as random, so the
threshold sets the size: if about one place in 64,000 falls below it, parts are about
64 KB long. A shortest and a longest size stop the extremes.

A cut depends only on the bytes just before it, so the cuts after an edit move with
the text and keep their names.

We tested this on a 95 MB file: one release of CPython's source packed into a
single file. Each edit is five bytes.

| Edit                  | Fixed 4 MB parts | Fixed 64 KB parts | Content cuts, 64 KB average |
| --------------------- | ---------------- | ----------------- | --------------------------- |
| Added at the start    | 95 MB            | 95 MB             | 19 KB                       |
| Added in the middle   | 51 MB            | 48 MB             | 35 KB                       |
| Changed in the middle | 4 MB             | 64 KB             | 35 KB                       |
| Added at the end      | 3.3 MB           | 22 KB             | 21 KB                       |

An added word sends kilobytes with content cuts. Fixed parts send everything
after the word.

The cuts are cheap. One core cut 138 to 155 MB a second and hashed 368 to
375 MB a second with SHA-256. The link carries 12 MB a second, so the network
stays the limit.

### Most files are small

A real folder is not one large file. 93% of the 4,545 files in a CPython
release are under 64 KB, and only one is over 4 MB. A small file is one part
whatever the cut, so it goes up whole when it changes.

We replayed eight real updates of CPython's source, from 3.12.0 to 3.12.8.
Each update changed 432 to 694 files, out of about 4,500.

| Way to send                   | Bytes sent over eight updates |
| ----------------------------- | ----------------------------- |
| Every file                    | 771 MB                        |
| Only the changed files, whole | 196 MB                        |
| Fixed 64 KB parts             | 178 MB                        |
| Content cuts, 64 KB average   | 149 MB                        |

On a folder of source code, sending only the changed files did most of the
saving. Content cuts saved a quarter more. They matter for a large file
where bytes are added or removed in the middle. For a database or a disk image,
which is overwritten in place, fixed parts do nearly as well.

> **Common mistake:** crediting the cuts with the saving. Say first that only
> changed files go up, then where the cuts help.

## Design: the other devices learn of it

**What is missing:** the phone does not know that the laptop saved something. If every
device asks every 5 seconds, that is the 2 million requests a second from the start.

```mermaid
flowchart LR
  M[Metadata service] -->|folder changed| N[Notify servers]
  N -->|ask now| B[Phone]
  B -->|changes after N| M
  B -->|parts it lacks| O[(Object storage)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class N new
```

Each device keeps a connection open to a notify server. When a folder changes,
the server sends a short note: "ask now". The device then asks for the changes
after the last number it knows, and fetches the parts it lacks.

The note may be lost. So the device asks on the next note, when it reconnects
after a flight, and also every few minutes. A lost note then delays a change and
never hides it. A phone may fetch only the names and load a
file when it is opened.

## Deep dive: two people change one file apart

Ana and Ben share a spreadsheet and change it on two flights. Each upload
names the version it started from. Ana lands first, and her edit becomes
version 2. Ben's still says "from version 1", while the file is at 2.

The server keeps both. Ben's is saved beside the file as
`plan (Ben's laptop).xlsx`. The service cannot read the meaning of a
spreadsheet, so it does not guess. The later save does not win, because Ben
would overwrite hours of Ana's work and neither would be told. The conflicted
copy loses nothing: both edits are kept, and the change log names each.

## Deep dive: a program deletes every file

A delete is a new version that says "deleted". The list before it still
exists, so a restore writes that old list again as the newest version. A job
frees a part only when no current version lists it and no version replaced in
the last 30 days does.

Old versions share most parts with new ones, so history costs little. We
stored all nine CPython releases:

| Stored as                     | Bytes for nine releases |
| ----------------------------- | ----------------------- |
| Full copies                   | 866 MB                  |
| Each distinct file once       | 291 MB                  |
| Each distinct 64 KB part once | 243 MB                  |

Nine versions cost less than three full copies.

## Deep dive: the size of a part

Smaller parts resend less after an edit, and every list gets longer. A list
entry is a SHA-256 and a length, about 40 bytes. A 1 GB file in 1 KB parts is
a million entries, 40 MB of list.

We tried five average sizes over the eight updates:

| Average part | Sent over eight updates | List of one release |
| ------------ | ----------------------- | ------------------- |
| 16 KB        | 94 MB                   | 361 KB              |
| 64 KB        | 149 MB                  | 209 KB              |
| 256 KB       | 181 MB                  | 179 KB              |
| 1 MB         | 194 MB                  | 175 KB              |
| 4 MB         | 196 MB                  | 174 KB              |

On these files, 16 KB sent half of what 4 MB sent, and the list only doubled.
The server pays more: an exabyte in 64 KB parts is 15 trillion rows, against
240 billion with 4 MB.
Small files make the list short whatever the size, because each is one part.

[Dropbox](https://docs.dropboxapi.com/dropbox-api/docs/technical-reference/content-hash) cuts files into 4 MB blocks. rsync picks about the square root of the
file size, between 700 bytes and 128 KB. Pick the size from the files you
hold, and measure it.

## Other designs that work

- **rsync's way.** The receiver sends a hash of each fixed block it has. The
  sender slides a weak hash over its file to find those blocks at any offset.
  It needs no stored parts, and each sync costs a pass over both files.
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
hash says, so five bytes added to a 95 MB file sent 35 KB, where 4 MB blocks
sent 51 MB. Two edits from the same version are both kept, the second as a
conflicted copy. A delete is a version, so the file can come back."

Now say it yourself in [the practice question](https://lab.rising.sh/problems/file-sync/).

## Built and measured

We built the parts, the content cuts and a folder that keeps versions,
conflicts and deletes, and replayed nine real releases of CPython's source
through it. The code, the results and the guesses the numbers proved wrong are
in the [file sync experiment](../../../../experiments/file-sync/).
