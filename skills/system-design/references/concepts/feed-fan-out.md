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
posts of every account the reader follows and merge them by time.

A write costs one row. A read costs one lookup for each account. With 300
accounts, one feed is 300 lookups, spread over many servers. The feed waits for
the slowest of them.

## Copy on write

Keep a list of post ids for each reader. When an author posts, a worker adds the
id to the list of every follower. The feed is then one read of one list.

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

Take 100 million people who open the feed 10 times a day. They follow 300
accounts each, and write 20 million posts a day. An author has 300 followers on
average.

| | Gather on read | Copy on write |
| --- | --- | --- |
| Feeds read a day | 1 billion | 1 billion |
| Lookups for the feeds | 300 billion | 1 billion |
| Writes for the posts | 20 million | 6 billion |

Copying does 7 billion operations where gathering does 300 billion. Copying wins
because people read far more often than they write.

## One author with 30 million followers

The average hides the worst case. One post of this author is 30 million writes.
One Redis took about 500,000 of them a second when we measured it, so the last
follower gets the post after a minute. If the workers finish one post before
they start the next, every other post waits that minute too.

The waiting of the others has a simple fix. A worker copies a part of the big
post, puts it behind the other posts and takes the next one. The followers of
the big author still wait a minute, and each post still costs 30 million writes.

So use both ways:

- For most authors, copy on write.
- For the few with very many followers, store the post once. The feed gathers
  their posts on read and merges them into the list.

A reader follows few such accounts, so the read gets a few more lookups. Those
lookups ask for the same few lists all the time, so a cache answers nearly all
of them.

Choose the border by how late a post may be. At 500,000 writes a second, a post
for 1 million followers is in all lists after two seconds.

## Details that matter

- **Cut the lists.** Nobody scrolls back 5,000 posts. Keep the newest 200 ids,
  and gather older posts from the authors. In a Redis list, 200 ids take about
  2 KB, so 100 million readers need 210 GB before copies. A sorted set takes
  five times as much.
- **Skip people who are away.** Do not write to the list of someone who has not
  opened the app for a month. Build it on read when they return.
- **Page by the last post seen.** Page 2 as "skip 20" shows a post twice when a
  new one arrives. "Older than this id" does not.
- **Show authors their own post at once.** Add it in the reply, because the copy
  in the list may take a moment.

## In the interview

Do the arithmetic for the average, and then for the largest account. "Copying
costs 6 billion writes a day and saves 300 billion lookups, so I copy. An author
with 30 million followers would keep the workers busy for a minute with each
post, so I gather those few on read."
