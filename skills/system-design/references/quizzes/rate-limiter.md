---
questions:
  - id: boundary
    ask: >-
      The limit is 100 requests a minute, counted from the start of each clock minute.
      A customer sends 100 at 10:00:59 and 100 more at 10:01:00. What happens?
    options:
      - text: The second hundred is refused, because two seconds are within one minute.
        why: The counter knows only clock minutes. At 10:01:00 it starts again from zero.
      - text: All 200 get through.
        right: true
        why: >-
          The counter went back to zero between them, so 200 requests pass in two
          seconds. A token bucket has no such edge. It allows 100 at once,
          and 100 more only over the next minute.
      - text: Half of the second hundred is refused.
        why: >-
          That is close to what a sliding window does, because it still weighs the last
          minute. A counter for each clock minute forgets it.
  - id: last-token
    ask: >-
      A key has one request left. Two servers each read "1 left" from Redis, allow
      their request, and write "0 left". How do you stop this?
    options:
      - text: Let Redis do the check and the take in one script.
        right: true
        why: >-
          Redis runs a script alone, from start to end. The second server sees 0 left and
          refuses.
      - text: Read the count twice before each write.
        why: Both servers can read twice before either of them writes. The gap is still there.
      - text: Use a faster network between the servers and Redis.
        why: The gap gets shorter and does not close. A busy key finds it again.
      - text: Give each server its own counter.
        why: With 30 servers, one key could then spend its limit up to 30 times.
  - id: redis-silent
    ask: >-
      Redis stops answering in the busiest hour. Requests wait for it, and the whole API
      slows down. What should each server do?
    options:
      - text: Wait longer, so that no request is counted wrongly.
        why: >-
          The wait is what breaks the API. Servers run out of connections, and customers
          far from their limit get errors too.
      - text: Refuse every request until Redis is back.
        why: >-
          Now the limiter causes the outage. It exists to protect customers from each
          other, and this stops all of them.
      - text: Allow every request until Redis is back, because the API matters more.
        why: >-
          The API answers, but a key stuck in a loop has no limit at all for as long as
          the outage lasts.
      - text: Give up after a few milliseconds and use a rough limit of its own.
        right: true
        why: >-
          It is not exact, and it keeps the API up with every key still limited. Size the
          local limit for how the load balancer spreads requests: a thirtieth when it
          spreads each request, the full limit when it pins a connection to one server.
  - id: remember-refusal
    ask: >-
      One key sends 20,000 requests a second and nearly all are refused. Each refusal still
      asks the same Redis machine. What is the cheapest fix?
    options:
      - text: Add more Redis machines.
        why: One key lives on one machine. New machines take other keys, and this one stays hot.
      - text: Remember on each server that the key is refused until a certain time.
        right: true
        why: >-
          Redis already said when the next token comes. Until then, the server can refuse
          from memory, with no call.
      - text: Raise the limit of that key.
        why: The customer's loop would take the larger limit too, and the API would carry it.
  - id: changed-limit
    ask: >-
      Servers keep each key's limit in memory for 60 seconds. Support lowers the limit of
      a key in the middle of an incident. What makes it apply at once, and safely?
    options:
      - text: Read the limit from Postgres on every request, so that nothing can be old.
        why: That is 50,000 reads a second for a value that almost never changes.
      - text: Keep limits for 1 second instead of 60.
        why: >-
          It works, and it costs up to 60 times the reads, all day, for a change that
          happens now and then.
      - text: Tell every server to drop the key, and keep the 60 seconds as well.
        right: true
        why: >-
          The message makes the change fast. The 60 seconds cover a server that missed the
          message, so none of them keeps an old limit for long.
---
