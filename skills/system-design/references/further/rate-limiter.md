---
title: More on the rate limiter
summary: A million requests a second over forty shards, the headers that tell a client what is left, and callers who own a whole block of addresses.
---

# More on the rate limiter

The [lesson](../lessons/rate-limiter.md) checks 50,000 requests a second with two Redis
shards. These parts go past that. Read them when the lesson is clear, or when an
interviewer has time left.

## Deep dive: spread a million checks over many shards

The API grows to 1 million requests a second on 600 servers. One Redis process
runs about 50,000 checks a second, on one core, before they start to queue.

```mermaid
flowchart LR
  S[API servers, ×600] --> H{Hash of the caller}
  H -->|sk_42| A[(Shard 1:<br/>all buckets of sk_42)]
  H -->|sk_77| B[(Shard 2)]
  H -->|203.0.113.9| C[(Shard 40)]
```

- **What breaks:** two shards. Checks arrive faster than they can run them, so each
  one waits behind all the others.
- **Fix:** more [shards](../concepts/sharding.md), with half of each core free. At
  25,000 checks a second each, a million needs 40. We ran one to four shards at that
  rate. The busiest Redis used 46% to 61% of its core, so the load does split.
- **Cost:** there are 40 machines to run, each with a copy that can take over.

**Adding a shard moves callers.** Suppose the shard is the hash divided by 40, and you
take the remainder. With 41 shards nearly every remainder changes, so nearly every caller
moves. Instead, cut the hashes into many fixed parts, and keep a small table that says
which shard has each part. The new shard takes some parts from each of the others, and
about one caller in 41 moves. Each one starts with a full bucket, which gives it one extra
burst.

Redis Cluster works this way, and it calls the parts slots. One script may use only names
in one slot. A caller's two buckets therefore share a
[hash tag](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/#hash-tags),
the part in braces, and only that part is hashed: `limit:{sk_42}:all` and
`limit:{sk_42}:history`.

**One busy key gets no help from more shards.** Its limit is counted in one place. Two
things keep that load small:

- The largest plan allows 10,000 requests a minute, or 167 a second. That is
  little for a shard.
- The servers answer the refusals from memory. But each server remembers alone.
  With 600 of them, up to 600 may ask for each token that returns.

**A dead shard takes a fortieth of the callers with it.** Give each server one
circuit breaker for each shard. With one breaker for all, that fortieth would open it for
everyone.

The forty shards are designed and not measured.

## Deep dive: headers that say what is left

A good client slows down before it is refused. For that it needs two facts on every
answer: its limit, and what is left now.

```http
RateLimit-Policy: "key";q=100;w=60
RateLimit: "key";a=37;w=22
```

- **The first line** is the rule: a quota of 100 for a window of 60 seconds.
- **The second** is the state: 37 are left for the next 22 seconds.
- **It is not a standard yet.** The syntax is from an
  [IETF draft](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/)
  and may change. Many APIs still send `X-RateLimit-Limit` and
  `X-RateLimit-Remaining`. Pick one and write it down for your customers.

## Deep dive: a caller with many addresses

People without a key are counted by address, 10 requests a minute. One person's script
sends 1,000 and is never refused.

- **What breaks:** addresses of the newer kind, IPv6, are handed out in blocks. One home
  connection often gets 2^64 of them, and a script can use a new one each time.
- **Fix:** count the first 64 bits of an IPv6 address, which name the block. Count an
  IPv4 address whole.
- **Cost:** everyone behind one connection shares a limit, such as an office. That is
  fine here, because a real customer has a key.
