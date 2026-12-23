---
questions:
  - id: new-code
    ask: >-
      Twenty servers create links at the same time. Every code must be different. Which way
      needs no talk between the servers on each create?
    options:
      - text: Hash the long address and keep seven characters, which any server can do alone.
        why: >-
          Two addresses can share seven characters, so each create must look first. One
          address given twice also gets one code, and here each create is a new link.
      - text: Each server takes a block of numbers in advance and turns them into codes.
        right: true
        why: >-
          Blocks never overlap, so a server hands out codes alone until its block is used
          up. A crash wastes the rest of a block, which costs nothing.
      - text: Ask the database for the highest code and add one.
        why: Two servers can read the same highest code. The codes also run in order, so anyone can guess the next.
  - id: redirect
    ask: >-
      A creator can give a link an end date. Do you answer an open with a 301, "go there from
      now on", or a 302, "go there this time"?
    options:
      - text: A 301, because it is faster the second time.
        why: >-
          It is faster because the browser may remember it and skip you. Then it goes on opening
          the link after its end date.
      - text: A 302, because the browser asks you each time.
        right: true
        why: >-
          You see every open, so you can stop the link on its day. The cost is one request to you
          for each click.
      - text: Either one. The browser asks you in both cases.
        why: A browser may keep a 301 and go straight to the long address next time.
  - id: ended-link
    ask: >-
      Links live in Redis for a day. One of them ends at noon, and people go on opening it all
      afternoon. What do you store in Redis?
    options:
      - text: The link, set to leave Redis at noon.
        why: >-
          No visitor gets the old page. But each open after noon finds nothing in Redis and
          reads Postgres, only to learn that the link is over.
      - text: The link with its end date, and every open compares the date with the clock.
        right: true
        why: >-
          The copy stays, and it answers "this link has ended" without asking Postgres.
      - text: The link alone. A job deletes the ended ones from Redis every hour.
        why: The link then works for up to an hour after its end.
  - id: viral
    ask: >-
      One link gets 50,000 opens a second. The Redis machine that holds it answers
      slowly under the load. You add nine more Redis machines. What changes?
    options:
      - text: Each machine now takes a tenth of those opens.
        why: That is true for many different links. This is one link, and it has one home.
      - text: Opens get slower, because there are more machines to ask.
        why: A server works out which machine has the code. It asks that one only.
      - text: Nothing. One link still lives on one machine.
        right: true
        why: >-
          The other nine have nothing to do for it. Keep the link in each server's own
          memory for a few seconds, and Redis hears about it a few times a second.
  - id: postgres-cap
    ask: >-
      Redis is empty and twenty servers read from Postgres. Postgres accepts 100
      connections. How many reads may each server run at once?
    options:
      - text: "4"
        right: true
        why: >-
          Twenty servers with 4 each is 80. That leaves some for creating links. The cap
          is set per server, so always multiply it by the number of servers.
      - text: "10"
        why: Twenty servers with 10 each is 200. Postgres refuses half of them.
      - text: "100"
        why: That is the limit for all servers together. One server could take every connection.
      - text: No limit. Postgres will make them wait.
        why: >-
          Postgres does not make them wait. It refuses a connection over its limit. Creating
          a link then fails too.
  - id: not-found
    ask: >-
      A server reads a code, finds nothing, and is about to store "not found" in Redis. At
      that moment someone creates this code. How do you avoid a 404 for a link that exists?
    options:
      - text: Never store "not found".
        why: >-
          It is safe, but a poster with a typo then sends every visitor to Postgres.
      - text: Store "not found" for a day, so it is rarely written.
        why: The mistake is as likely as before and now lasts a day.
      - text: Let the creator write the link to Redis, and store "not found" only on an empty key.
        right: true
        why: >-
          Whoever comes second, the link wins. "Not found" never replaces it, and it lives
          for a few seconds only.
  - id: bad-link
    ask: >-
      A link leads to a page that steals passwords. You mark it as blocked in Postgres, and
      visitors still arrive at the page. Where does the old answer live?
    options:
      - text: In Redis and in the memory of every server.
        right: true
        why: >-
          Do not hunt for the copies. Put the code on a list of blocked codes that every server
          fetches every 2 seconds and checks before it redirects. Then no old copy counts.
      - text: Only in Redis.
        why: Delete it there, and each server still answers from its own memory for a while.
      - text: Nowhere. Postgres needs a few seconds to update the row.
        why: Postgres has the new state as soon as it commits. It is not asked, because the caches answer first.
---
