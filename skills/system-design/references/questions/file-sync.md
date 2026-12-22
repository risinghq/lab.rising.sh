---
title: File sync
level: intermediate
summary: Keep one folder the same on a laptop, a phone and a colleague's computer, send only what changed, and never lose a file to a conflict or a delete.
brief: >-
  Design a service like Dropbox. A person keeps a folder on several devices,
  and some folders are shared with colleagues. A change on one device shows on
  the others within seconds. Devices work offline, on a train or a flight, and
  catch up when they connect. Files range from a note of a few bytes to a disk
  image of 50 GB. Design how a changed file travels, how the other devices
  learn of it, what happens when two people change one file apart, and how a
  deleted file comes back.
scale:
  - figure: 50 million
    label: people
  - figure: 10 million
    label: devices online at once
  - figure: 20 GB
    label: in a typical folder
  - figure: 30 days
    label: to bring back any version
functional:
  - Upload a change from one device and show it on the others.
  - Work offline and catch up when the device connects.
  - Share a folder with other people.
  - Bring back a deleted file or an older version.
nonFunctional:
  - A change shows on the other devices within seconds.
  - A small edit to a large file does not resend the file.
  - A saved file is never lost, not to a conflict and not to a delete.
outOfScope:
  - Editing a document together in real time.
  - Search inside files.
  - Billing and plans.
concepts:
  - large-files
  - live-delivery
  - capacity-arithmetic
lesson: file-sync
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the service must do, in three to five short sentences. Cover what
      happens after a person saves a file, and what a laptop does after ten
      hours offline.
    points:
      - id: upload-change
        required: true
        text: A changed file goes up and comes down elsewhere.
        ask: What happens after a person saves a file?
        answer: The device sends the change, and every other device of that folder fetches it.
      - id: offline
        required: true
        text: Offline devices catch up.
        ask: A laptop was on a flight for ten hours. What does it do when it lands?
        answer: It sends its own changes and fetches everything that changed since the last change it knows.
      - id: restore
        required: false
        text: Old versions come back.
        answer: A person can bring back a deleted file or the file as it was on an earlier day.
  - kind: non-functional
    minutes: 4
    prompt: >-
      Work out the storage for 50 million folders of 20 GB. Work out the
      requests if ten million devices ask for news every 5 seconds. Then say how
      much should go up when one word changes in a file of 1 GB.
    points:
      - id: storage
        required: true
        text: Works out the storage.
        ask: How much do 50 million folders of 20 GB take?
        answer: One exabyte before any copy is shared. Most of it never changes, and many files are the same for many people.
        concept: capacity-arithmetic
      - id: polling-cost
        required: true
        text: Sees the cost of asking.
        ask: Ten million devices each ask "anything new?" every 5 seconds. How many requests is that?
        answer: 2 million a second, and nearly every answer is "nothing".
        concept: capacity-arithmetic
      - id: small-edit
        required: true
        text: A small edit sends little.
        ask: A person adds a word to a 1 GB file. How much should go up?
        answer: A few kilobytes, not a gigabyte. Measured on a 95 MB file, five added bytes sent 35 KB with the right cuts, and 51 MB with parts of a fixed size.
  - kind: entities
    minutes: 3
    prompt: >-
      Name each thing the service must remember. Say what you store for the
      bytes, what a version of a file is, and what tells a device which changes
      it missed.
    points:
      - id: parts
        required: true
        text: Parts named by their content.
        ask: What do you store for the bytes?
        answer: Parts, each named by the SHA-256 of its bytes. A part never changes, so it is stored once in each account.
        concept: large-files
      - id: versions
        required: true
        text: A version is a list of parts.
        ask: What is a file, then?
        answer: "A path, a version number and the list of its parts' names. A new version is a new list."
      - id: change-log
        required: true
        text: A log of changes per folder.
        ask: How does a device know what it missed?
        answer: Each folder has a numbered log of changes. A device keeps the last number it saw and asks for everything after it.
  - kind: api
    minutes: 2
    prompt: >-
      Give the calls a device needs to send a changed file and to catch up with
      others, with what goes in and what comes back.
    points:
      - id: calls
        required: true
        text: Calls for parts, files and changes.
        ask: What calls does the service need?
        answer: "POST /parts/missing with a list of names, which returns the ones the server lacks. PUT /parts/NAME for each of those. POST /files with the path, the version it started from and the list. GET /changes?after=N for the log."
        concept: resource-apis
  - kind: design
    title: Sending a changed file
    minutes: 6
    scenario: >-
      A person changes a 1 GB file on a laptop. The laptop has a 100 Mbit/s
      connection, and the other devices need the new version.
    prompt: >-
      Say how the laptop cuts the file, and what one word added at the start
      does to those cuts. Say how it sends only what the server lacks. Then drop
      the connection halfway, and say what the other devices see.
    points:
      - id: content-cuts
        required: true
        text: Cuts where the content says.
        ask: The laptop cuts the file every 4 MB. One word is added at the start. Why does everything go up again?
        answer: Every byte after the word moved, so every part has new bytes and a new name. Cut where a rolling hash of the last bytes hits a pattern instead, and the cuts move with the text. Measured, adding five bytes at the start sent the whole 95 MB with fixed parts and 19 KB with content cuts.
      - id: ask-first
        required: true
        text: Asks which parts are missing.
        ask: How does the laptop avoid sending parts the server has?
        answer: It sends the list of names first. The server answers with the names it lacks, and only those go up, straight to object storage.
        concept: large-files
      - id: commit-last
        required: true
        text: Writes the list last.
        ask: The connection drops halfway. What do the other devices see?
        answer: The old version. The server accepts the new list only when every part in it is stored, so nobody fetches a version with holes.
      - id: cut-speed
        required: false
        text: Knows the cutting is cheap.
        answer: Measured on one core, the cutting ran at over 130 MB/s and SHA-256 at over 360 MB/s. A 100 Mbit/s link carries 12 MB/s, so the network is the limit.
  - kind: design
    title: The other devices learn of it
    minutes: 5
    scenario: >-
      The new version is stored. Ten million devices are online, and three of
      them hold this folder.
    prompt: >-
      Say how the three devices learn of the change without asking every few
      seconds. Then say what they do next, and what happens if that news gets
      lost.
    points:
      - id: open-line
        required: true
        text: Keeps a line open to say "something changed".
        ask: How do the three devices learn of it without asking every few seconds?
        answer: Each keeps a connection open to a notify server. The server sends a short note that the folder changed.
        concept: live-delivery
      - id: pull-after-note
        required: true
        text: The device then asks for the changes.
        ask: The note gets lost. What then?
        answer: Nothing breaks. The note only says "ask now". The device asks for all changes after its last number, on the next note, when it reconnects, and every few minutes.
      - id: device-decides
        required: false
        text: The device decides what to fetch.
        answer: A phone may fetch only the names and load a file when it is opened. A laptop fetches the parts it lacks.
  - kind: deep-dive
    title: Two people change one file apart
    minutes: 5
    prompt: >-
      Ana and Ben share a spreadsheet. Both change it on two flights. Both land
      and connect, Ana first.
    points:
      - id: base-version
        required: true
        text: Each upload names the version it started from.
        ask: How does the server see the conflict?
        answer: Both edits started from version 1. Ana's arrives and becomes version 2. Ben's still says "from version 1", and the file is now at 2.
      - id: conflicted-copy
        required: true
        text: Keeps both.
        ask: What does the server do with Ben's?
        answer: It saves it beside the file as "plan (Ben's laptop).xlsx". The service cannot read the meaning of a spreadsheet, and no work is lost.
      - id: no-last-wins
        required: false
        text: Knows the later one should not win.
        answer: Ben would overwrite hours of Ana's work, and neither of them would be told.
  - kind: deep-dive
    title: A program deletes every file
    minutes: 5
    prompt: >-
      A bad program deletes all 9,000 files in a person's folder, and the sync
      removes them on every device.
    points:
      - id: soft-delete
        required: true
        text: A delete only marks.
        ask: How do the files come back?
        answer: A delete is a new version that says "deleted". The list before it still exists, so restoring writes that list again as the newest version.
      - id: keep-parts
        required: true
        text: Parts stay for 30 days.
        ask: When are the bytes really freed?
        answer: A job frees a part when no current version uses it and no replaced version from the last 30 days does.
      - id: history-cost
        required: false
        text: Knows the history costs little.
        answer: Old versions share most parts with new ones. Measured on nine releases of CPython's source, full copies took 866 MB, each distinct file stored once took 291 MB, and each distinct 64 KB part 243 MB.
  - kind: deep-dive
    title: The size of a part
    minutes: 4
    prompt: >-
      Smaller parts send fewer bytes after an edit. Why not cut every 1 KB?
    points:
      - id: list-grows
        required: true
        text: Sees that the list grows.
        ask: What gets bigger with small parts?
        answer: The list of each file, and the rows the server keeps for each part. A 1 GB file in 1 KB parts is a million names, 40 MB of list.
      - id: small-files
        required: true
        text: Knows most files are small.
        ask: Most files in a folder are under 64 KB. What does that mean for the part size?
        answer: A small file is one part whatever the size, so it is sent whole when it changes. Measured on CPython's source, sending only the changed files did most of the work. Eight updates sent 196 MB of 771 MB, and 64 KB content cuts brought it to 149 MB.
      - id: middle-size
        required: false
        text: Picks the size from the files.
        answer: Dropbox cuts files into 4 MB blocks, and rsync picks about the square root of the file size, between 700 bytes and 128 KB. Measured on CPython's source, 16 KB parts sent 94 MB over eight updates and 4 MB parts sent 196 MB, while the list of a release only grew from 174 KB to 361 KB. Pick the size from the files you hold.
---

A device cuts each changed file into **parts** where its content says, names
each part by its hash, and asks the server which ones are **missing**. It sends
those straight to object storage and then writes the new **list**. A **notify
server** tells the other devices to ask for the folder's **changes**.

```mermaid
flowchart LR
  A[Laptop] -->|missing parts| O[(Object storage)]
  A -->|new list| M[Metadata service]
  M --> L[(Versions and change log)]
  M -->|folder changed| N[Notify servers]
  N -->|ask now| B[Phone]
  B -->|changes after N| M
  B -->|parts it lacks| O
```

## Sending little

Cuts fall where a rolling hash of the last bytes hits a pattern, so an edit
changes the parts around it and leaves the rest with their names.

## Conflicts

Each upload names the version it started from. When that is not the current
one, the server keeps both and names the second a conflicted copy.

## History

A delete is a version too. Parts stay while the current version lists them, or a
version replaced in the last 30 days does.

## Trade-offs

- Smaller parts resend less and make every list and every table longer.
- A shared part store saves space and lets a stranger test whether a file
  exists, so share parts within an account.
- A conflicted copy loses nothing and leaves the person to merge by hand.
