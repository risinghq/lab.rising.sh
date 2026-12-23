---
title: Feeds and fan-out
family: reads
summary: Copy a post to every follower, or gather the posts when someone opens the feed. One account with millions of followers decides it.
---

# Feeds and fan-out

A person opens the app and sees the newest posts of the accounts they follow.
Someone has to bring those posts together. It can happen when the post is
written or when the feed is read.

## Gather on read

Store each post once, under its author. To build a feed, ask for the newest
posts of every account the reader follows and merge them by time. This is called
fan-out on read.

A write costs one row. A read costs one lookup for each account. With 200
accounts, one feed is 200 lookups.

## Copy on write

Keep a list of post ids for each reader. When an author posts, a worker adds the
id to the list of every follower. The feed is then one read of one list. This is
called fan-out on write.

```mermaid
flowchart TD
  P[New post] --> Q[Queue]
  Q --> W[Workers add it to each list]
  W --> A[Ana]
  W --> B[Ben]
  W --> C[The others]
  A --> R[Feed: one read]
```

Put the id in the list, and not the text. An edit or a delete then changes one
row. The feed reads the texts by id from a cache.

## What it costs

Take 50 million people who open the feed 8 times a day. They follow 200
accounts each, and write 10 million posts a day. An author has 200 followers on
average.

| | Gather on read | Copy on write |
| --- | --- | --- |
| Feeds read a day | 400 million | 400 million |
| Lookups for the feeds | 80 billion | 400 million |
| Writes for the posts | 10 million | 2 billion |

Copying does 2.4 billion operations where gathering does 80 billion. Copying wins
because people read far more often than they write.

> **A good place to stop the first time.** Copy on write, because reads are many. The next parts are
> about the authors for whom that goes wrong.

## One author with 20 million followers

The average hides the worst case. One post of this author is 20 million writes.
One Redis took about 500,000 of them a second when we measured it, so the last
follower gets the post after 40 seconds.

**What breaks:** if the workers finish one post before they start the next, every other post waits
those 40 seconds too.

**Fix:** a worker copies a part of the big post, puts it behind the other posts and takes the next one.

**Cost:** the followers of the big author still wait, and each post is still 20 million writes.

## Use both ways

- For most authors, copy on write.
- For the few with very many followers, store the post once. The feed gathers
  their posts on read and merges them into the list.

A reader follows few such accounts, so the read gets a few more lookups. They ask for the same few
lists all the time, so a copy in each server answers nearly all of them.

**Where is the border?** Choose it by how late a post may be. At 500,000 writes a second, a post
for 1 million followers is in all lists after two seconds.

## Details that matter

- **Cut the lists.** Nobody scrolls back 5,000 posts. Keep the newest 200 ids,
  and gather older posts from the authors. In a Redis list, 200 ids take
  2.1 KB, so 50 million readers need 105 GB before copies. A sorted set takes
  five times as much.
- **Skip people who are away.** Do not write to the list of someone who has not
  opened the app for a month. Build it on read when they return.
- **Page by the last post seen.** Page 2 as "skip 20" shows a post twice when a
  new one arrives. "Older than this id" does not.
- **Show authors their own post at once.** Add it in the reply, because the copy
  in the list may take a moment.

## In the interview

Do the arithmetic for the average, and then for the largest account. "Copying
costs 2 billion writes a day and saves 80 billion lookups, so I copy. An author
with 20 million followers would keep the workers busy for 40 seconds with each
post, so I gather those few on read."
