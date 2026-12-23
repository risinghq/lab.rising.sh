---
title: Search suggestions
level: intermediate
summary: Show five searches after every letter before the next key lands, and put this hour's news in them.
brief: >-
  A search box shows five suggestions under what a person has typed, and
  changes them after every letter. The suggestions are the searches other
  people made most often that begin with those letters. When something happens
  in the news, people should see it in the box within minutes, not tomorrow.
  Design how the suggestions are counted, stored and served.
scale:
  - figure: 30 million
    label: searches a day
  - figure: "5"
    label: suggestions under the box
  - figure: 240 ms
    label: a usual pause between two keys
  - figure: Minutes
    label: until a search in the news shows
functional:
  - After each letter, show the five most searched texts that begin with what was typed.
  - Rank suggestions by how often people searched for them.
  - Show a search that rises in the news within minutes.
nonFunctional:
  - The answer arrives before the next key, well under a usual pause of 240 ms.
  - The box keeps working at the busiest hour of the day.
  - A suggestion that should not show can be removed within seconds.
outOfScope:
  - The search results page itself.
  - Spelling correction.
  - Suggestions that differ for each person.
concepts:
  - capacity-arithmetic
  - read-through-caching
  - per-node-caches
lesson: autocomplete
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the box must do, in two to four short sentences. Cover what a
      person sees after each letter, how many suggestions there are, and what
      "most often" is counted from.
    points:
      - id: five-per-letter
        required: true
        text: Five suggestions after each letter.
        ask: A person types "ca". What do they see?
        answer: The five searches that begin with "ca" and were made most often, in that order.
      - id: popular-is-counted
        required: true
        text: Popular means counted.
        ask: Where does "most often" come from?
        answer: From counting past searches. Each search text has a count, and the box ranks by it.
      - id: news
        required: false
        text: The news shows soon.
        answer: A search that suddenly many people make shows in the box within minutes, even though its count over the day is small.
  - kind: non-functional
    minutes: 4
    prompt: >-
      Work out how many requests a second reach the servers at the busiest hour.
      Then say how fast an answer must be, and why typing sets that time.
    points:
      - id: rate
        required: true
        text: Works out the requests a second.
        ask: How many requests a second reach the servers at the busiest hour?
        answer: >-
          A box asks once per letter until the search shows, about 7 letters. 30 million searches
          times 7 are 210 million a day, about 2,500 a second. The busiest hour has perhaps three
          times the mean, about 7,500.
        concept: capacity-arithmetic
      - id: before-next-key
        required: true
        text: Sets the time budget from typing.
        ask: How fast must an answer be?
        answer: >-
          Before the next key. A usual pause between keys is about 240 ms, and the network takes
          part of it, so the server should answer in a few milliseconds.
      - id: removal
        required: false
        text: Takes a suggestion down within seconds.
        answer: An insult or a private name must leave every list within seconds, without waiting for a rebuild.
  - kind: entities
    minutes: 3
    prompt: >-
      Name what you store about past searches. Then say what you could store so
      that one letter in the box costs one row.
    points:
      - id: search-count
        required: true
        text: A search and its count.
        ask: What do you store about past searches?
        answer: "Search: the text in lower case, and how often it was made in the period counted."
      - id: list-per-beginning
        required: true
        text: A list for each beginning.
        ask: What can you store so that the box reads one row?
        answer: "Suggestions: a beginning, such as \"ca\", and its five best searches in order."
  - kind: api
    minutes: 2
    prompt: >-
      Give the call the box makes after a letter, with what goes in and what
      comes back. Say who else may keep the answer, and for how long.
    points:
      - id: call
        required: true
        text: One call, cacheable.
        ask: What does the box call?
        answer: GET /suggestions?q=ca, which returns five strings. The same beginning gives the same answer for minutes, so browsers and servers may keep it.
        concept: resource-apis
  - kind: design
    title: Sort the matches on each key
    minutes: 5
    scenario: >-
      The searches are in a table with an index on the text. For each key, the
      server reads every search that begins with what was typed, sorts them by
      count and returns five.
    prompt: >-
      Work out how many searches the server reads and sorts for one or two
      letters. Then set that against the requests at the busiest hour, and say
      if it holds.
    points:
      - id: range-size
        required: true
        text: Sees how many match a short beginning.
        ask: How much does that read for one or two letters?
        answer: >-
          Every match. On a day of 1.5 million searches, "s" had 128,747 and "ca" 22,539. Sorting
          them took 31 ms and 8 ms.
      - id: live-capacity
        required: true
        text: Checks it against the rate.
        ask: Can sorting live keep up with the busiest hour?
        answer: >-
          No. Measured on eight cores, it answered 993 requests a second with all eight busy,
          against about 7,500 needed.
        concept: capacity-arithmetic
  - kind: design
    title: Lists made before anyone types
    minutes: 6
    scenario: >-
      Each night a job makes the five best for every beginning and stores them
      as one row per beginning. A key reads one row.
    prompt: >-
      Say what one key costs now. Say how the job builds the lists without
      sorting every range again. Then work out how large all the lists are, and
      at which length you stop.
    points:
      - id: one-row
        required: true
        text: Reads one stored list.
        ask: What does a key cost now?
        answer: >-
          One lookup by key. Measured, 0.12 to 0.17 ms, and 48,938 answers a second on three
          cores, more than six times the busiest hour.
      - id: build-from-longer
        required: true
        text: Builds each level from the one below.
        ask: How do you build millions of lists without sorting each range again?
        answer: >-
          The five best under "ca" are among the five best of each "ca?" below it and the search
          "ca" itself. Build the longest beginnings first, then each shorter one from the lists one letter longer.
          Measured, 10.4 million lists took 98 s.
      - id: size
        required: true
        text: Works out the size.
        ask: How large are all the lists, and where do you stop?
        answer: >-
          10.4 million lists took 1.8 GB in Postgres and 3.2 GB in memory. Past 20 letters few
          searches are left, so those are sorted live in under a millisecond.
      - id: node-cache
        required: false
        text: Keeps the busiest beginnings in each server.
        answer: >-
          Short beginnings are asked most. Keeping the busiest 100,000 in each server's memory
          answered 91% of the asks without the database.
        concept: per-node-caches
  - kind: deep-dive
    title: Fewer requests from the box
    minutes: 4
    prompt: >-
      The box asks after every letter. How do you send fewer requests, and
      what does each way cost the person typing?
    points:
      - id: wait-for-pause
        required: true
        text: Waits for a pause, and knows its price.
        ask: The box waits until the typing pauses. How long should it wait?
        answer: >-
          A wait shorter than the person's own pause saves little. For a usual typist, 100 ms cut
          7.3 requests to 6.9, and 200 ms to 4.4. Every answer also arrives that much later.
      - id: browser-keeps
        required: false
        text: Keeps past answers in the browser.
        answer: When the person deletes a letter, the answer for the shorter beginning is already there, with no request.
        concept: read-through-caching
  - kind: deep-dive
    title: The news at 14:00
    minutes: 5
    prompt: >-
      The lists are built at night. At 14:00 a famous name is in the news and
      everybody starts typing it. How does it show in the box by 14:05?
    points:
      - id: count-the-hour
        required: true
        text: Counts the last hour apart.
        ask: What do you count, and how often?
        answer: >-
          The searches of the last hour, every minute. Each search is written to a log, and a job
          adds up the log minute by minute. Those sums make the hour and the day. Measured, the
          risers among 1.6 million different texts were found in 1.4 s.
      - id: risers
        required: true
        text: Mixes in the searches that rise.
        ask: Which searches go into the answer, and how?
        answer: >-
          Those whose hour runs at three times their pace over the day. Weigh their hour as a
          whole day of such hours and merge them with the nightly five. Measured, the top risers
          showed after one letter, where the nightly list needed 3 to 9.
      - id: not-rebuild
        required: false
        text: Does not rebuild everything.
        answer: Rebuilding all the lists every minute repeats a 98 s job for a handful of searches that changed.
  - kind: deep-dive
    title: A program pushes an insult
    minutes: 3
    prompt: >-
      Someone has a program search for an insult with a name in it, 100,000
      times. What stops it from showing to everybody?
    points:
      - id: count-people
        required: true
        text: Counts people, not searches.
        ask: How do you keep one program from counting as many people?
        answer: Count each person or device once per search text per day, so the program counts once.
      - id: block-list
        required: true
        text: Checks a block list on every answer.
        ask: How do you take down a suggestion that got through?
        answer: A small list of blocked texts checked when each answer is served. It works within seconds, with no rebuild.
---

Each night a job counts how many people made each search that day, and stores the **five best for every
beginning**. A key reads one stored row. The **last hour** is counted every
minute, and searches that rise in it are mixed into the answer.

```mermaid
flowchart LR
  B[Search box] -->|GET /suggestions?q=ca| S[Suggestion server]
  S -->|one row, if not in memory| L[(Lists per beginning)]
  S -->|risers| H[(Last hour counts)]
  Q[Searches made] --> D[(Day counts)]
  Q --> H
  D -->|nightly build| L
```

## The lists

A list holds the five best searches for one beginning. The build starts at 20
letters and makes each shorter level from the one below it, so no range is
sorted twice.

## Serving a key

Each server keeps the 10,000 busiest beginnings in memory, which answers about two thirds of the keys. For
the others it reads one row. Past 20 letters no row exists, and the few matches
are sorted live. Before it answers, it drops every text that is on a short block
list, so a bad suggestion is gone within seconds.

## The news

A search rises when its last hour runs at three times its pace over the day, and
has at least 100 searches.
Its hour is weighed as a day of such hours and merged with the nightly five.

## Trade-offs

- The lists take more space than the searches they come from: 1.8 GB for a
  table of 93 MB.
- A wait in the box saves requests and delays every answer by the same time.
- The day's counts are a night old. Only the risers of the last hour are
  fresh.
