---
title: Metrics and alarms
level: advanced
summary: Collect 500 numbers from each of 10,000 servers, draw a year of one in a second, and wake the right person once.
brief: >-
  A company runs 10,000 servers. Each sends 500 numbers about itself every 10
  seconds: processor, memory, requests, errors and the time each request took.
  Engineers draw charts of any number over a day or a year, and the person on
  duty is woken when users are hurt. Design how the numbers are collected and
  stored, how a year is drawn, how the slowest 1% of requests is found across
  servers, and how an alarm reaches one person once.
scale:
  - figure: "10,000"
    label: servers
  - figure: "500"
    label: numbers from each server
  - figure: 10 seconds
    label: between two readings
  - figure: 1 year
    label: of history in a chart
functional:
  - Take in every reading from every server.
  - Draw any number over a chosen time, from an hour to a year.
  - Show the time under which 99% of requests finish, for one service.
  - Wake the person on duty when users are hurt.
nonFunctional:
  - A chart of a year opens in about a second.
  - A reading shows in charts within a minute.
  - One fault wakes one person once.
outOfScope:
  - Logs and traces of single requests.
  - The dashboard editor.
  - Billing for the stored data.
concepts:
  - capacity-arithmetic
  - queues-and-retries
  - dependency-failure
lesson: metrics
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the system must do, in three to five short sentences. Cover what
      each server sends and how often, and what a chart asks for.
    points:
      - id: write-path
        required: true
        text: Readings come in all the time.
        ask: What does each server do every 10 seconds?
        answer: It sends its 500 numbers, each with a name, labels such as the service, and the time.
      - id: read-path
        required: true
        text: Charts read ranges.
        ask: What does a chart ask the store for?
        answer: One number, with some labels, between two times. A day or a year of it.
      - id: alarm-on-users
        required: false
        text: Alarms watch what users feel.
        answer: Failed orders and slow pages wake someone. A busy processor alone does not.
  - kind: non-functional
    minutes: 4
    prompt: >-
      Say how fast a chart must open and how fresh a value must be. Then work
      out how many values a second arrive, and how much that is a day at 16
      bytes each. Say how you make a value smaller. Then say what decides how
      much memory the store needs.
    points:
      - id: rate
        required: true
        text: Works out the volume.
        ask: How many values a second is that, and how much a day at 16 bytes each?
        answer: 10,000 × 500 ÷ 10 is 500,000 values a second. A day is 43 billion, about 700 GB at 8 bytes of time and 8 of value.
        concept: capacity-arithmetic
      - id: smaller-points
        required: true
        text: Makes each point smaller.
        ask: 700 GB a day is too much. What makes a point smaller?
        answer: Store the gap between times and the bits that changed between values. Readings are regular and change little, so most points take a few bits. Measured on real readings, a point took 2.6 bytes, not 16.
      - id: series-count
        required: true
        text: Counts series, not values.
        ask: What sets the memory the store needs?
        answer: The number of series, one for each mix of name and labels. Each keeps an open block in memory.
  - kind: entities
    minutes: 3
    prompt: >-
      Name what you store. Say what identifies one line on a chart, and what one
      reading of it holds.
    points:
      - id: series
        required: true
        text: A series and its points.
        ask: What do you store?
        answer: "Series: a name and labels, such as cpu{host=m_12}. Points: a time and a value. Hours: the lowest, the highest, the sum and the count for each hour."
      - id: blocks
        required: false
        text: Points are packed in blocks.
        answer: Two hours of one series go into one block. A block is written once and read whole.
  - kind: api
    minutes: 2
    prompt: >-
      Give the call that writes readings and the call that reads them for a
      chart, with what goes in and what comes back.
    points:
      - id: calls
        required: true
        text: Write and read calls.
        ask: What calls does the store need?
        answer: POST /write with a batch of points from each server, and GET /query?name=&labels=&from=&to=&step= for a chart.
        concept: resource-apis
  - kind: design
    title: A store for the readings
    minutes: 6
    scenario: >-
      Each server sends its batch to collectors behind a load balancer. The
      collectors write the points to a time-series store.
    prompt: >-
      Follow one batch from the server to the store. Say what happens to it
      while the store restarts for a minute. Then say what a customer id as a
      label would do to the store, and why.
    points:
      - id: queue
        required: true
        text: Puts a queue before the store.
        ask: The store restarts for a minute. What happens to the readings?
        answer: They wait in a queue, such as Kafka, and the store reads them when it is back. Nothing is lost, and charts are a minute late.
        concept: queues-and-retries
      - id: labels
        required: true
        text: Keeps labels with few values.
        ask: A team adds the customer id as a label. Why does the store run out of memory?
        answer: Each mix of labels is a series. 100 countries × 50 pages are 5,000 series. With 2 million customers there are 10 billion possible. Measured, one series with 120 open points took about 650 bytes in memory. With a two-hour block of 720 points it is about 2.3 kB. Ids go in logs.
      - id: split-by-series
        required: false
        text: Splits the store by series.
        answer: Hash the name and labels to choose a store node, so one series lives on one node and a chart reads one place.
        concept: sharding
  - kind: design
    title: A chart of a year
    minutes: 5
    scenario: >-
      A chart shows one year of one number that is read every 10 seconds. It
      takes too long to open.
    prompt: >-
      Work out how many points the chart reads. Say what you keep so that a year
      is cheap to draw, and which values you keep for each stretch of time, so
      that a short peak still shows.
    points:
      - id: too-many-points
        required: true
        text: Sees how many points a year is.
        ask: How many points does the chart read?
        answer: A year has 3.15 million readings every 10 seconds. Measured, unpacking and grouping them took a quarter of a second for one series, and a chart often has hundreds.
      - id: rollups
        required: true
        text: Keeps hourly values.
        ask: What do you keep so a year is cheap to draw?
        answer: For each hour, the lowest, the highest, the sum and the count. A year is 8,760 hours, read in well under a millisecond.
      - id: keep-max
        required: true
        text: Keeps the highest value.
        ask: Why not keep only the hourly average?
        answer: An average hides a short peak. In real processor readings, almost half of the hours that touched 90% had a mean under 50%.
      - id: drop-raw
        required: false
        text: Drops old raw points.
        answer: Keep raw points for two weeks and hours for a year. The hours of a year took 280 kB per series.
  - kind: deep-dive
    title: The slowest 1% across servers
    minutes: 5
    prompt: >-
      Each server of a service reports the time under which 99% of its requests
      finished. How do you get that time for the whole service?
    points:
      - id: no-average
        required: true
        text: Knows that percentiles do not average.
        ask: Why not take the average of the servers' numbers?
        answer: A percentile of the whole depends on every request, not on the summaries. Measured on real calls, the average was within 10% for only one service in five.
      - id: not-highest
        required: false
        text: Knows the highest is too high.
        answer: The highest of them is never too low, but one quiet slow server sets it. Measured, it was too high for almost every service, by three and a half times in the middle case.
      - id: histograms
        required: true
        text: Merges counts.
        ask: What do servers send instead?
        answer: Counts of requests in time ranges, a histogram. Counts add up across servers, and the 99% lies in the range where the sum passes 99%. Measured, every service came within 2% of the true value.
  - kind: deep-dive
    title: The database goes down at 3 in the morning
    minutes: 5
    prompt: >-
      The main database stops. Every service that needs it starts to fail, and
      each one has an alarm. Say how many alarms fire, what should wake the
      person on duty, and what happens to the other alarms.
    points:
      - id: blast
        required: true
        text: Sees how far one fault spreads.
        ask: How many alarms fire?
        answer: Every service that calls the database, and every service that calls those. Measured on Alibaba's call graph, one busy database had 2,972 direct callers and 6,934 services above it.
        concept: dependency-failure
      - id: alert-on-symptoms
        required: true
        text: Alarms on what users feel.
        ask: What should wake the person on duty?
        answer: A few alarms on what users feel, such as failed orders. The services' alarms go into the same message as details, with the database at the top.
      - id: group
        required: false
        text: Groups and quiets alarms.
        answer: Group alarms that start together, send one page, and repeat it only if nobody answers.
---

Servers send readings to **collectors**, which put them in a **queue**. The
store reads the queue, packs the points in **blocks**, and keeps **hourly
values** beside them. Charts read hours for long ranges and points for short
ones. Alarms read the same store. Each part of the store and the alarm program run
twice, so one dead machine stops nothing.

```mermaid
flowchart LR
  S[10,000 servers] -->|batches| C[Collectors]
  C --> Q[[Queue]]
  Q --> T[(Time-series store, split by series)]
  T -->|every hour| H[(Hourly values)]
  D[Charts] --> T
  D --> H
  A[Alarms] --> T
  A -->|one page| P[Person on duty]
```

## Making points small

A block holds two hours of one series. It keeps the gap between times and the
bits that changed between values, so a regular reading that changes little
takes a few bits.

## A year in a second

Each hour keeps its lowest, highest, sum and count. A year is 8,760 of them,
and the highest still shows a short peak.

## The slowest 1%

Servers send counts of requests by time range. Counts add up, and the
percentile comes from the sum.

## Trade-offs

- A label with many values multiplies the series and the memory.
- Hourly values lose the shape inside the hour, so old charts are coarse.
- A histogram's ranges set its error: wider ranges, fewer counts, a rougher
  percentile.
