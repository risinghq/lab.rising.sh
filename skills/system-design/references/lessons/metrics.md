---
title: Metrics and alarms
summary: Collect 500 numbers from each of 10,000 servers, draw a year of one in a second, merge the slowest 1% across servers, and wake the right person once.
---

# Worked example: metrics and alarms

## The problem

A company runs 10,000 servers. Each sends 500 numbers about itself every 10
seconds. Engineers draw charts of any number over a day or a year, and the
person on duty is woken when users are hurt.

- Scale: 10,000 servers, 500 numbers each, a reading every 10 seconds, a year
  of history.
- Out of scope: logs and traces of single requests, the dashboard editor,
  billing for the stored data.

Four questions change the design. Ask them, then state the answer you assume:

- **How long is history kept?** A year for charts. Exact points only for the
  last two weeks.
- **How fresh must a chart be?** A reading shows within a minute. Nobody needs
  it within a second.
- **Which labels do teams add?** A label says what a number is about, such as the
  service, the host, the region or the page. Ask about ids now, because a label with a
  customer id makes a new line of numbers for every customer.
- **What wakes someone?** What users feel: failed orders, slow pages. Not a
  busy processor on its own.

## Functional requirements

- Take in every reading from every server.
- Draw any number over a chosen time, from an hour to a year.
- Show the time under which 99% of requests finish, for one service.
- Wake the person on duty when users are hurt.

## Non-functional requirements

- A chart of a year opens in about a second.
- A reading shows in charts within a minute.
- One fault wakes one person once.

The arithmetic:

- 10,000 servers × 500 numbers ÷ 10 seconds = **500,000 values a second**.
- A day has 86,400 seconds, so 43 billion values.
- At 8 bytes of time and 8 of value, that is **about 700 GB a day**, and
  250 TB a year. The store must make each point much smaller.

## Core entities

Server `m_12` reports its processor every 10 seconds:

| Name and labels    | Time     | Value |
| ------------------ | -------- | ----- |
| `cpu{host="m_12"}` | 10:00:00 | 41    |
| `cpu{host="m_12"}` | 10:00:10 | 41    |
| `cpu{host="m_12"}` | 10:00:20 | 42    |

`cpu` is the name, and `host` is a label. Together they name one line on a chart, which
is called a series.

```mermaid
erDiagram
  SERIES ||--o{ POINT : "one per reading"
  SERIES ||--o{ HOUR : "one per hour"
  SERIES {
    string name
    map labels
  }
  POINT {
    int time
    float value
  }
  HOUR {
    int start
    float min
    float max
    float sum
    int count
  }
```

- **Series**: a name and its labels. Every different mix of labels is a new series.
- **Point**: one reading, a time and a value.
- **Hour**: a summary of one hour, with its lowest value, its highest, the sum and the
  count. It is there for the chart of a year.

## API

- `POST /write`: a batch of points from one server.
- `GET /query?name=cpu&labels=host:m_12&from=&to=&step=1h`: one series over a
  range, at a step.

## Design: a store for the readings

Start with one store. Every server sends its batch to it every 10 seconds, and the
store writes the numbers down.

```mermaid
flowchart LR
  S[Servers] --> T[(Store)]
```

A company with a hundred servers can stop here. They send 5,000 values a second, and a
chart with a hole after a restart is no disaster. Ours has 10,000 servers.

Three things go wrong as the company grows. Each one adds a part:

1. **The store restarts.** The readings sent in those minutes are lost, and every
   chart has a hole. Put a queue in front, such as Kafka, that keeps the batches on
   disk. A few collectors take the batches from the servers and write them to the
   queue. A restart now makes the charts late, not empty.
2. **The series outgrow one machine.** A new label multiplies them: with a label for three
   regions, each series can become three. Split the store. A hash of the
   name and labels picks the node, so all points of one series are on one node.
3. **A node dies.** Its charts and alarms stop with it. Let a second node read the
   same part of the queue and hold the same series.

```mermaid
flowchart LR
  S[Servers] --> C[Collectors]
  C --> Q[[Queue]]
  Q --> A[(Half A, two nodes)]
  Q --> B[(Half B, two nodes)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class C,Q,A,B new
```

### Making each point small

At 16 bytes a point the store takes 700 GB a day, so the size of a point matters more
than anything else here. Look at four readings of one series:

| Time     | Gap  | Value | What is new             |
| -------- | ---- | ----- | ----------------------- |
| 10:00:00 |      | 41    | everything              |
| 10:00:10 | 10 s | 41    | the gap                 |
| 10:00:20 | 10 s | 41    | nothing                 |
| 10:00:30 | 10 s | 42    | the value, by a little  |

Most readings say almost nothing new, so write down only what changed:

- **The time.** If the gap is the same as the last one, write a single bit.
- **The value.** If it is the same as the last one, write a single bit. If not, write only
  the bits of the number that differ.

The third reading then takes 2 bits, not 16 bytes. To read one point, the store has to
start at the first and follow the changes. So it packs two hours of a series into one
block, writes the block once and reads it whole.

The scheme comes from Facebook's Gorilla paper, and Prometheus uses it too. We
packed real readings from 1,028 of Alibaba's machines, 37.9 million points:

| Way                     | Bytes a point |
| ----------------------- | ------------- |
| Plain time and value    | 16            |
| gzip of the plain bytes | 3.43          |
| Only what changed       | 2.57          |

That is about a sixth of 16, so 700 GB a day becomes about 110 GB. Memory use changes
slowly and took 2 bytes a point. A noisy number, the memory bandwidth, took 9.

> **Common mistake:** promising a tenth of 16 bytes without asking how steady the
> readings are. Our steady year took 1.3 bytes a point. These real readings came
> at uneven gaps, from 10 s to several minutes, and took 2.6.

### Labels with many values

A team counts requests by country and page. Each mix is a series of its own, so 100
countries and 50 pages are 5,000 series. Then somebody adds the customer id as a label.
With 2 million customers there are 10 billion possible series.

We filled a store with a million series of real readings, each with an open
block of 120 points, and measured its memory:

| Series    | Memory a series | Of it, packed points |
| --------- | --------------- | -------------------- |
| 100,000   | 651 bytes       | 169 bytes            |
| 1,000,000 | 633 bytes       | 169 bytes            |

At 120 points, most of the memory is the name, the labels and the map that finds
them. Our two-hour block holds 720 points, about 1.9 kB at 2.6 bytes each, so a series takes about
2.3 kB. A million customers active in a day are a million series, about 2.3 GB,
before a single other label. Keep ids in logs, and only labels with few
values in metrics. The store fills up with series, not with values.

## Design: a chart of a year

A year of readings every 10 seconds is 3.15 million points for one series.

| Read                | Bytes  | Time to draw |
| ------------------- | ------ | ------------ |
| Every point, packed | 4.1 MB | 256 ms       |
| Hourly values       | 280 kB | 0.23 ms      |

The hourly values are 8,760 rows of four numbers. They are 1,000 times faster
to draw. A chart of 500 hosts reads 500 series, so the raw points would take
two minutes, and the hours a tenth of a second.

### Why keep the highest

An hourly average hides a short peak. We counted the hours of real processor
readings that touched 90% or more: 1,994 of 182,489. In 875 of those, almost
half, the average stayed under 50%. Without the highest, almost half of the
peaks are gone from the chart.

Keep raw blocks for two weeks and hours for a year. The hours of a year are
280 kB a series, so 5 million series take 1.4 TB.

> **A good place to stop the first time.** The design now takes in every reading and draws
> a year of it. The two deep dives are separate problems: one about percentiles, one about
> alarms.

## Deep dive: the slowest 1% across servers

Each server knows the time under which 99% of its requests finished, its p99.
The service has many servers. What is the p99 of the service?

Two answers come to mind: take the average of the servers' numbers, or take the highest.
We tried both on real calls that Alibaba published: 13.1 million of them, to 857 services
that each run as ten copies or more. A copy is called a pod there. For each service we
computed the true p99 of all its calls, and compared:

| Guess                       | Within 10% of the truth | Too low | Too high | Middle ratio |
| --------------------------- | ----------------------- | ------- | -------- | ------------ |
| Average of the pods' p99    | 21% of services         | 54%     | 25%      | 0.86         |
| Highest pod's p99           | 3%                      | 0%      | 97%      | 3.5          |
| Added counts, shown below   | 100%                    | 0%      | 0%       | 1.01         |

- **The average** gives a pod with ten calls the same weight as a pod with ten thousand.
  It was wrong for four services in five.
- **The highest** is set by one slow pod. In the middle case it was three and a half times
  the truth, which is no use for an alarm.

A percentile depends on every request, so it cannot be worked out from other percentiles.

### Send counts, not percentiles

Let each pod count its requests by how long they took. Counts can be added:

| Pod                       | Under 100 ms | 100 to 200 ms | 200 to 400 ms |
| ------------------------- | ------------ | ------------- | ------------- |
| Busy, 1,000 requests      | 998          | 2             | 0             |
| Quiet and slow, 5         | 0            | 0             | 5             |
| **Service, 1,005 in all** | **998**      | **2**         | **5**         |

99% of 1,005 requests is 995. The first range already holds 998, so the p99 of the service
is under 100 ms. Now try the average. If the pods report 90 ms and 300 ms, it says 195 ms,
because of five requests.

Such a set of counts is called a histogram. With ranges that each grow by the same small
ratio, every service in our test came within 2% of the truth. The cost is more series: thirty
ranges make thirty series for each pod and page.

## Deep dive: the database goes down at 3 in the morning

The busiest database in that file of calls served 363,635 calls in three
minutes. We looked for every service that calls it, then for every service that calls
those, and so on:

| Services                             | Count |
| ------------------------------------ | ----- |
| Call it directly                     | 2,972 |
| Call it, or call a service that does | 6,934 |
| Share of all 17,142 services         | 40%   |

When it stops, up to 6,934 services can see errors, though only 4% of users' requests
reach it. If each has its own alarm on any error, the person on duty is woken
6,934 times.

- **Alarm on what users feel.** Failed orders and slow pages. These are a
  handful, whatever the cause.
- **Group what starts together.** Alarms that fire in the same minute go into
  one page, with the services as details.
- **Name the cause.** The database is the one they share, and it goes at the
  top.

> **Common mistake:** picturing a few hundred services above one database. A
> real graph had 6,934, two services in five. Grouping is not a nicety at that
> size.

## Other designs that work

- **Push or pull.** In the design above, the servers send their readings. Prometheus asks
  each server for them on a timer, which it calls scraping. Asking shows at once that a server stopped answering;
  pushing works through firewalls.
- **A column store.** ClickHouse keeps points in columns and compresses them.
  It is slower to write one point and faster to scan many series.
- **Sketches instead of histograms.** A sketch is a small summary of many values, such as
  t-digest or DDSketch. Two sketches can be added, as two histograms can. DDSketch promises
  how far off a percentile can be, for example 1%, whatever the values are.

## Say it in a minute

"500,000 values a second is 700 GB a day at 16 bytes. I pack two hours of each
series into a block that keeps the gap between times and the bits that changed
in each value. Real readings took 2.6 bytes a point. Memory goes with the
number of series, about 2.3 kB each, so ids stay out of labels. A year of
one series is 3 million points, so I keep hourly lowest, highest, sum and
count: 8,760 rows, read in under a millisecond. The highest matters: almost
half of the hours that touched 90% had an average under 50. The p99 of a
service comes from merged histograms; the average of the pods' p99s was within
10% for only one service in five. And one database had 6,934 services above
it, so alarms page
on what users feel and group the rest into one message."

Now say it yourself in [the practice question](https://lab.rising.sh/problems/metrics/).

## Built and measured

We packed Alibaba's public machine readings, filled a store with series, drew a
year both ways, and merged p99s over Alibaba's public call graph. We measured
each claim twice. The code, the results and the guesses the numbers proved wrong
are in the [metrics experiment](../../../../experiments/metrics/).
