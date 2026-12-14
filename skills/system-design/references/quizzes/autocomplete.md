---
topic:
  title: Search suggestions
  summary: Suggest five searches after every letter, faster than a person can type the next one.
  group: media
  order: 2
concepts: [read-through-caching, per-node-caches, capacity-arithmetic]
questions:
  - id: load
    ask: >-
      People do 30 million searches a day and type 10 letters for each. The box asks the server
      after every letter. How many requests a second is that on average?
    options:
      - text: About 350
        why: That is the number of searches. Each one asks ten times.
      - text: "About 3,500"
        right: true
        why: 300 million requests ÷ 86,400 seconds. The evening has perhaps three times as many.
      - text: "About 35,000"
        why: Ten letters for 30 million searches are 300 million requests a day. Divide by 86,400.
  - id: precompute
    ask: >-
      A person types "ca". Two million past searches begin with it. How do you get the five
      most popular in a few milliseconds?
    options:
      - text: Keep the five best ready for each beginning, and look up "ca".
        right: true
        why: >-
          The work happens once, before anyone types. A lookup by key then takes well under a
          millisecond.
      - text: Find all that begin with "ca", sort them by count and take five.
        why: The index finds them quickly, and then 2 million rows have to be sorted for one letter.
      - text: Let the search engine look for "ca" in all pages.
        why: This finds pages. The box should show what other people searched for.
  - id: fewer
    ask: The server is fast, and you still want to send fewer requests. What helps without hurting people?
    options:
      - text: Ask only after the fifth letter.
        why: Suggestions are worth most at the second and third letter. At five, many are done.
      - text: Wait until the typing pauses for a tenth of a second, and keep past answers in the browser.
        right: true
        why: >-
          A quick typist sends two or three requests where it was ten. When they delete a letter,
          the answer is there already.
      - text: Send the whole list of suggestions to the browser.
        why: The list has many millions of entries. The page would load hundreds of megabytes.
  - id: fresh
    ask: >-
      The lists are built every night. At 14:00 there is an earthquake, and everybody types
      "earth". What do you add?
    options:
      - text: Build all lists every minute.
        why: It goes over months of searches each time, for a handful of words that changed.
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
