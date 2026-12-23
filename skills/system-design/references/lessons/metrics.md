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
| `cpu{host="m_12"}` | 10:00:20 | 41    |

`cpu` is the name, and `host` is a label. Together they name one line on a chart, which
is called a series.

```mermaid
erDiagram
  SERIES ||--o{ POINT : "one per reading"
  SERIES {
    string name
    map labels
  }
  POINT {
    int time
    float value
  }
```

- **Series**: a name and its labels. Every different mix of labels is a new series.
- **Point**: one reading, a time and a value.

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
chart with a hole after a restart is no disaster. Ours has 10,000 servers. The next three
sections take one problem each.

## Design: a queue for the minutes when the store is down

**What breaks:** the store restarts. The readings sent in those minutes are lost, and every chart has
a hole.

**Fix:** put a queue in front of it. A queue keeps the batches on disk, in order, until the store has
read them. Kafka is a common one. The servers do not write to it themselves. They send to a
collector, a small program that takes batches from many servers and puts them in the queue.

```mermaid
flowchart LR
  S[Servers] --> C[Collectors]
  C --> Q[[Queue]]
  Q --> T[(Store)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class C,Q new
```

**Cost:** two more things to run. In return, a restart makes the charts late and not empty.

## Design: make each point small

At 16 bytes a point the store takes 700 GB a day. Look at four readings of one series:

| Time     | Value | What is new            |
| -------- | ----- | ---------------------- |
| 10:00:00 | 41    | everything             |
| 10:00:10 | 41    | the gap of 10 s        |
| 10:00:20 | 41    | nothing                |
| 10:00:30 | 42    | the value, by a little |

Most readings say almost nothing new, so write down only what changed:

- **The time.** If the gap is the same as the last one, write a single bit.
- **The value.** If it is the same as the last one, write a single bit. If not, write only
  the bits of the number that differ.

The third reading then takes 2 bits, not 16 bytes.

**Cost:** to read one point, the store has to start at the first and follow the changes. So it
packs two hours of a series into one block and reads the block whole.

We packed 37.9 million real readings from Alibaba's machines this way. They took 2.57 bytes a
point, so 700 GB a day becomes about 110 GB.

> **Common mistake:** promising a number without asking how steady the readings are. Memory use
> changes slowly and took 2 bytes a point. A noisy number took 9.

## Design: keep ids out of the labels

A team counts requests by country and page. Each mix is a series of its own, so 100
countries and 50 pages are 5,000 series. Then somebody adds the customer id as a label.

**What breaks:** the store keeps the newest two hours of every series in memory. So each series costs
memory, however few points it has. We worked it out from our test:

| In memory for one series           | Bytes       |
| ---------------------------------- | ----------- |
| Two hours of points, 720 × 2.57    | about 1,850 |
| Its name, its labels and the index | about 450   |
| **Together**                       | **2,300**   |

A million customers active in a day are a million new series, about 2.3 GB, for one number about
them.

**Fix:** use only labels with few values, and put ids in the logs. The store fills up with
series, not with values.

## Design: split the store

**What breaks:** at 2.3 kB each, 5 million series take 11.5 GB of memory. One machine could just hold it
today, but two things grow:

- **A new label multiplies the series.** Count requests by status code, and one number for each
  server becomes five or more.
- **A restart takes longer.** Two hours are 3.6 billion values to read back from the queue, and until
  then the newest part of every chart is missing.

**Fix:** split the store in two halves, and later in more parts. The name and labels of a series
decide its half, so all points of one series are together, and a chart of it reads one place.

```mermaid
flowchart LR
  Q[[Queue]] --> A[(Half A)]
  Q --> B[(Half B)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class A,B new
```

**Cost:** a chart of many series asks both halves. See [sharding](../concepts/sharding.md).

## Design: a second machine for each half

**What breaks:** one machine dies, and the charts and alarms of its half stop.

**Fix:** a second machine reads the same part of the queue. It holds the same series, so it can answer
at once. When the first one comes back, it reads its newest two hours from the queue again.

**Cost:** twice the machines.

## Design: a chart of a year

A year of readings every 10 seconds is 3.15 million points for one series.

**What breaks:** drawing them took 256 ms in our test. A chart of 500 servers reads 500 series, so
it would take two minutes.

**Fix:** for each hour of a series, also keep four numbers: the lowest value, the highest, the sum
and the count. A year is then 8,760 rows. One series draws in 0.23 ms, and 500 of them in a tenth
of a second.

**Cost:** 280 kB for each series and year, 1.4 TB for all of them. In return, the raw points can go
after two weeks.

## Design: why keep the highest

The sum and the count give the average, and an average hides a short peak. In real processor
readings, 1,994 hours touched 90% or more. In 875 of those, almost half, the average of the hour
stayed under 50%. A chart of averages would not show them.

## Design: a program that asks

**What is missing:** nobody looks at charts at 3 in the morning.

An alarm is a rule, such as "more than 1% of orders failed for five minutes". Every minute, a small
program asks the store for the numbers of each rule. When a rule is true, it sends a message to
the person on duty.

```mermaid
flowchart LR
  T[(Store)] <-->|every minute| A[Alarm program]
  A --> P[Person on duty]
  classDef new fill:#dbeafe,stroke:#2563eb
  class A new
```

Run two of them, because one can die. Both see the same fault, so both give the alarm the same key.
The service that calls the phone sends one message for each key and drops the second.

> **A good place to stop the first time.** The design now takes in every reading, draws
> a year of it and wakes somebody. Try the first questions of the
> [drill](../quizzes/metrics.md). The deep dives are two separate problems: a percentile
> for many servers, and too many alarms.

## Deep dive: the slowest 1% across servers

Each server knows the time under which 99% of its requests finished, its p99.
The service has many servers. What is the p99 of the service?

Two answers come to mind. We tried both on 13.1 million real calls to 857 services:

- **The average of the servers' numbers.** A server with ten calls then weighs as much as one with
  ten thousand. For four services in five, the result was more than 10% wrong. It can be too high
  or too low.
- **The highest of them.** One slow server sets it. For half of the services it was three and a half
  times the truth or more, which is no use for an alarm.

A percentile depends on every request, so it cannot be worked out from other percentiles.

## Deep dive: send counts, not percentiles

**Fix:** let each server count its requests by how long they took. Counts can be added:

| Server                    | Under 100 ms | 100 to 200 ms | 200 to 400 ms |
| ------------------------- | ------------ | ------------- | ------------- |
| Busy, 1,000 requests      | 998          | 2             | 0             |
| Quiet and slow, 5         | 0            | 0             | 5             |
| **Service, 1,005 in all** | **998**      | **2**         | **5**         |

99% of 1,005 requests is 995. The first range already holds 998, so the p99 of the service
is under 100 ms. Now try the average. If the servers report 90 ms and 300 ms, it says 195 ms,
because of five requests.

Such a set of counts is called a histogram.

## Deep dive: how many ranges?

- **What breaks:** each range is a series of its own, for each server and page. A hundred ranges
  make a hundred series out of one number.
- **Fix:** use few ranges, about thirty, and put a border where the alarm needs one, such as at
  500 ms.
- **Cost:** you know only between which two borders the answer lies. With many narrow ranges, every
  service in our test came within 2% of the truth. We did not measure thirty.

## Deep dive: the database goes down at 3 in the morning

In that file of real calls, 2,972 services call the busiest database. Others call those services.
In all, 6,934 services depend on it, 40% of the company.

- **What breaks:** if each has its own alarm on any error, the person on duty is woken 6,934 times.
- **Fix:** three rules.

  1. **Alarm on what users feel.** Failed orders and slow pages. These are a
     handful, whatever the cause.
  2. **Group what starts together.** Alarms that fire in the same minute go into
     one message, with the services as details.
  3. **Name the cause.** The database is the one they share, and it goes at the
     top.

- **Cost:** a fault that users do not feel yet wakes nobody. It has to show up as a task for the
  next morning.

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
service comes from added counts, never from an average of p99s. A program asks the store every
minute and wakes someone. One database had 6,934 services above it, so alarms go
by what users feel, and the rest is grouped into one message."

Now close the page and say it yourself.

## Built and measured

We packed Alibaba's public machine readings, filled a store with series, drew a
year both ways, and merged p99s over Alibaba's public call graph. We measured
each claim twice. The code, the results and the guesses the numbers proved wrong
are in the [metrics experiment](../../../../experiments/metrics/).
