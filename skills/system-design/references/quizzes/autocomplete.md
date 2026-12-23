---
concepts: [read-through-caching, per-node-caches, capacity-arithmetic]
questions:
  - id: load
    ask: >-
      People do 30 million searches a day. The box asks the server after every letter, and a
      search shows in the list after about 7 letters. How many requests a second is that on
      average?
    options:
      - text: About 350
        why: That is the number of searches. Each one asks once for every letter, about 7.3 times.
      - text: "About 2,500"
        right: true
        why: about 219 million requests ÷ 86,400 seconds. The busiest hour has perhaps three times as many.
      - text: "About 24,000"
        why: 30 million searches × 7.3 letters are about 219 million requests a day. Divide by 86,400.
  - id: precompute
    ask: >-
      A person types "s". 128,000 past searches begin with it. How do you get the five most
      popular in well under a millisecond?
    options:
      - text: Keep the five best ready for each beginning, and look up "s".
        right: true
        why: >-
          The work happens once, before anyone types. Measured, a lookup by key took 0.16 ms.
      - text: Find all that begin with "s", sort them by count and take five.
        why: The index finds them quickly, and then 128,000 rows are sorted. Measured, 31 ms.
      - text: Let the search engine look for "ca" in all pages.
        why: This finds pages. The box should show what other people searched for.
  - id: fewer
    ask: The server is fast, and you still want to send fewer requests. What helps, while the box still feels quick?
    options:
      - text: Ask only after the fifth letter.
        why: The box stays empty for four letters, and a quarter of searches would have shown by then.
      - text: Wait until the typing pauses, and keep past answers in the browser.
        right: true
        why: >-
          With a wait of 200 ms, a usual typist sends 4.4 requests where it was 7.3. When they
          delete a letter, the answer is there already.
      - text: Send the whole list of suggestions to the browser.
        why: The lists for one day of searches took 1.8 GB. No page can load that.
  - id: fresh
    ask: >-
      The lists are built every night. At 14:00 there is an earthquake, and everybody types
      "earth". What do you add?
    options:
      - text: Build all lists every minute.
        why: It goes over all the searches each time, for a handful of words that changed.
      - text: Write each search to the lists as it happens.
        why: Thousands of writes a second then hit the lists that must answer in milliseconds.
      - text: Nothing. The lists are right again tomorrow.
        why: People look for the news now. Tomorrow's list comes too late.
      - text: Count the searches of the last hour separately, and mix the fastest risers into the answer.
        right: true
        why: >-
          The last hour is small, so it can be counted every minute. The nightly lists stay as
          they are.
  - id: bad-words
    ask: >-
      Someone lets a program search for an insult with a name in it, 100,000 times. The next
      day it is suggested to everybody. What prevents this?
    options:
      - text: Count people instead of searches, and keep a block list that is checked on every answer.
        right: true
        why: >-
          One program then counts as one person. The block list removes a suggestion within
          seconds, without a new build.
      - text: Show only suggestions with more than 100,000 searches.
        why: The program then searches 200,000 times, and honest rare searches disappear.
      - text: Check all lists by hand before they go live.
        why: Nobody reads millions of entries each night.
---
