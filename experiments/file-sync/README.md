---
title: File sync
summary: Nine real releases of CPython's source sent through parts of a fixed size and parts cut by their content, with the bytes each edit sends, the cost of keeping every version, and the size of a part weighed against its list.
source: https://lab.rising.sh/practice/file-sync/
started: 2026-12-16
question: file-sync
status: done
lesson: "Name parts by their hash, cut them where the content says, and keep each version as a list. Five bytes added to a 95 MB file sent 35 KB with content cuts and 51 MB with 4 MB blocks, but on a folder of source code sending only the changed files did most of the work."
---

## Brief

Our question on file sync made claims about how little a small edit sends,
why parts of a fixed size fail after an insert, how cheap the cutting is, what
history costs and how large a part should be. Nobody had tried them. This
experiment checks each claim on real edits: the bug fix releases of CPython's
source, 3.12.0 to 3.12.8.

## Design

- A file is cut into parts. Each part is named by the SHA-256 of its bytes and
  stored once.
- Content cuts end a part where a gear hash of the last 32 bytes falls below a
  threshold, between a quarter and four times the average size.
- A version of a file is its list of part names. A save names the version it
  started from, so two saves from one version are both kept.
- A delete is a version too. Parts stay while the current version lists them,
  or a version replaced in the last 30 days does.

## Build

`src/` holds the design:

- `chunk.ts`: fixed cuts, content cuts and the parts between them.
- `sync.ts`: a folder on the server, with parts, versions, conflicted copies,
  deletes, restores and the change log.
- `sync.test.ts`: the cuts and the folder's rules, tested.

`bench/` downloads the releases and runs the tests:

- `lab.ts`: downloads each release once and keeps its files and their parts.
- `runs/`: one file for each test below.
- `chart.ts`: draws the charts from `results.json`.

`bun run measure` downloads the nine releases from python.org, about 1 GB
unpacked, into `/var/tmp/file-sync-bench`. `BENCH_DIR` moves that folder, and
`RELEASES` picks other releases. It then runs every test and writes
`results.json` and the charts.

```sh
cd experiments/file-sync
bun run measure
```

The [lesson](../../skills/system-design/references/lessons/file-sync.md) goes
through the design step by step, with diagrams.

## Data

- **Releases**: the source of CPython 3.12.0 to 3.12.8 from python.org. Each
  release has about 4,500 files, 93% of them under 64 KB. Each update changed
  432 to 694 files, 3,218 in all.
- **One large file**: a release packed into one file, each path followed by
  its bytes, 95 MB. It stands for a large file edited in many places, such as
  a database or a disk image.

## Measurements

Every test ran twice on a 4-core desktop (Intel i5-6500) with Bun 1.4.5. Every
count and size was the same in both. The speeds differ, as the text says.

| Claim in our first text | Measured |
| --- | --- |
| A small edit to a large file sends a few kilobytes. | **Yes.** Five added bytes sent 19 to 35 KB with content cuts. |
| Fixed parts resend everything after an insert. | **Yes.** 4 MB blocks sent the whole 95 MB after an insert at the start, and 51 MB after one in the middle. |
| Cutting and hashing are cheaper than the network. | **Yes.** Over 130 MB a second to cut and over 360 MB a second to hash, on one core. |
| Content cuts do the saving on a real folder. | **Partly.** Sending only the changed files cut 771 MB to 196 MB. Content cuts took it to 149 MB. |
| Old versions cost little. | **Yes.** Nine releases took 243 MB in 64 KB parts, against 866 MB of full copies. |
| A part of 64 KB to 1 MB is the best size. | **Wrong.** 16 KB sent 94 MB and 64 KB sent 149 MB, and the list only doubled. |

### One large file

Bytes sent after five bytes were added or changed in the packed 3.12.0, of
99,965,048 bytes.

| Edit | Whole file | Fixed 4 MB | Fixed 64 KB | Content 4 MB | Content 64 KB |
| --- | --- | --- | --- | --- | --- |
| Added at the start | 95 MB | 95 MB | 95 MB | 4.9 MB | 19 KB |
| Added in the middle | 95 MB | 51 MB | 48 MB | 2.5 MB | 35 KB |
| Changed in the middle | 95 MB | 4 MB | 64 KB | 2.5 MB | 35 KB |
| Added at the end | 95 MB | 3.3 MB | 22 KB | 10.1 MB | 21 KB |

![Bytes sent after a small edit, for each way to cut](charts/shift.svg)

Content cuts with a 4 MB average sent 10.1 MB after an insert at the end. The
last part grew, and a part may be up to four times the average, so a few large
parts near the end changed.

### Eight real updates

Bytes sent over the eight updates from 3.12.0 to 3.12.8, each file cut on its
own, as a sync client does.

| Way to send | Bytes sent |
| --- | --- |
| Every file | 771 MB |
| Changed files, whole | 196 MB |
| Fixed 4 MB | 196 MB |
| Fixed 64 KB | 178 MB |
| Content 4 MB | 196 MB |
| Content 64 KB | 149 MB |

![Bytes sent over eight updates, for each way to cut](charts/releases.svg)

Only one file is over 4 MB, so 4 MB parts send what whole files send.

### Keeping every version

| Stored as | Bytes for nine releases |
| --- | --- |
| Full copies | 866 MB |
| Each distinct file once | 291 MB |
| Each distinct fixed 64 KB part once | 272 MB |
| Each distinct content 64 KB part once | 243 MB |

![Bytes stored to keep nine releases](charts/history.svg)

### The size of a part

Content cuts at five average sizes, over the same eight updates.

| Average part | Sent | Parts in a release | List of a release |
| --- | --- | --- | --- |
| 16 KB | 94 MB | 9,243 | 361 KB |
| 64 KB | 149 MB | 5,347 | 209 KB |
| 256 KB | 181 MB | 4,585 | 179 KB |
| 1 MB | 194 MB | 4,474 | 175 KB |
| 4 MB | 196 MB | 4,464 | 174 KB |

### Speed

One core, on the packed 3.12.8 of 101,415,108 bytes, the middle of five tries.

| Sitting | Content cuts | SHA-256 |
| --- | --- | --- |
| First | 155 MB a second | 375 MB a second |
| Second | 138 MB a second | 369 MB a second |

### What these numbers do not show

- CPython's source is text in small files. A folder of photos, videos or
  office files has other sizes and other edits.
- The large file is a release packed into one, edited by hand in four places.
  It stands for a database or a disk image and is neither.
- Another bench may have run beside the speed test, so its speeds are the
  lowest to expect, and the two sittings differ.
- The list's size counts 40 bytes an entry, a SHA-256 and a length. A real
  server keeps more for each part, such as where it is stored.
- The tests count bytes. They do not time an upload over a real network.
