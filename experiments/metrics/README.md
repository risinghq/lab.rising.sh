---
title: Metrics and alarms
summary: Alibaba's public machine readings packed into Gorilla blocks, a year drawn from points and from hourly values, the p99 of each service merged three ways, and one database's reach through a real call graph.
source: https://lab.rising.sh/practice/metrics/
started: 2026-12-16
question: metrics
status: done
lesson: "Pack each series in blocks of gaps and changed bits, keep hourly lowest, highest, sum and count, merge histograms for a p99, and page on what users feel. Real readings took 2.6 bytes a point, and the average of p99s was within 10% for only one service in five."
---

## Brief

Our drill on metrics and alarms made claims about how small a point can get,
what a label with many values costs, why a year needs hourly values, how to
merge the slowest 1% across servers, and how far one fault spreads. Nobody had
tried them. This experiment checks each claim on Alibaba's public traces.

## Design

- Points are packed in blocks of two hours, one block for each series. A block
  keeps the change in the gap between times and the bits that changed between
  values, as Facebook's Gorilla paper does.
- Each hour of a series keeps its lowest, highest, sum and count.
- Each pod counts its calls in time ranges that grow by a fixed ratio. The
  service adds the counts and reads its p99 from the sum.

## Build

`src/` holds the store's parts:

- `bits.ts`: a writer and a reader of single bits.
- `gorilla.ts`: a block of points, packed and unpacked.
- `rollup.ts`: the hourly lowest, highest, sum and count.

`bench/` downloads the data and runs the tests:

- `lab.ts`: downloads the first rows of each trace once and reads them.
- `runs/`: one file for each test below.
- `chart.ts`: draws the charts from `results.json`.

`bun run measure` downloads the first rows of both traces from Alibaba's server
and keeps them, about 1.7 GB, in `/var/tmp/metrics-bench`. `BENCH_DIR` moves
that folder. It then runs every test and writes `results.json` and the charts.
It needs about 7 GB of memory.

```sh
cd experiments/metrics
bun run measure
```

The [lesson](../../skills/system-design/references/lessons/metrics.md) goes
through the design step by step, with diagrams.

## Data

- **Machine readings**: the first 7 million rows of Alibaba's 2018
  `machine_usage`, eight days of processor, memory, network and disk readings
  from about a thousand machines.
- **Calls**: the first 20 million rows of the 2022 microservices
  `CallGraph_0`, three minutes of calls between services. Each row names the
  caller, the service called, the pod that answered (`dminstanceid`) and the
  time the call took (`rt`).

## Measurements

Every test ran twice on a 4-core desktop (Intel i5-6500) with Bun 1.4.5. The
tables show the first time. Every count and size in the second was the same.
Its times were slower, because another bench ran beside it, and one memory
reading differed, as the text says.

| Claim in our first text | Measured |
| --- | --- |
| Gaps and changed bits make a point about a tenth of 16 bytes. | **Partly.** 2.57 bytes, about a sixth. gzip took 3.43. |
| A label with millions of values fills the memory. | **Yes.** About 650 bytes for each series, most of it the name and labels. |
| A year is 3 million points, and hourly values make it cheap. | **Yes.** 256 ms from points, 0.23 ms from 8,760 hours. |
| The hourly highest keeps a short peak that the average hides. | **Yes.** 875 of the 1,994 hours that touched 90% had an average under 50%. |
| The average of p99s is wrong, and the highest is never too low. | **Yes.** The average was too low for 54% of services and too high for 25%. The highest was too high for 97%. Merged counts were within 2% for all. |
| One database down sets off 200 alarms. | **Wrong.** 6,934 services call it, or call one that does. |

### Packing the points

| Way | Bytes a point |
| --- | --- |
| Plain time and value | 16 |
| gzip of the plain bytes | 3.43 |
| Gap and bit changes | 2.57 |

![Bytes a point, plain, gzip, and gaps with changed bits](charts/size.svg)

The test packed 37,908,934 points of 7,144 series from 1,028 machines. Packing
took 211 ns a point and unpacking 92 ns. By reading:

| Reading | Bytes a point |
| --- | --- |
| Processor | 2.5 |
| Memory | 2.03 |
| Memory bandwidth | 9.14 |
| Cache misses | 1.92 |
| Network in | 2.58 |
| Network out | 2.4 |
| Disk | 2.1 |

Gorilla expects a steady pace, where a gap equal to the last costs one bit.
These readings came at uneven gaps, such as 30, 20, 110 and 130 s, with a
middle gap of 60 s. A gap that differs from the last costs at least nine bits.
Memory bandwidth also jumps at every reading.

### Series in memory

The store kept one open block of 120 real processor readings for each series,
in a map from its name. Each name had a country, a page and a customer id.

| Series | Memory a series | Of it, packed points |
| --- | --- | --- |
| 100,000 | 651 bytes | 169 bytes |
| 1,000,000 | 633 bytes | 169 bytes |

The second sitting read 6,000 bytes a series at 100,000 series and 633 at a
million. Bun's heap size moves with its garbage collector, so a single reading
of it is rough.

100 countries and 50 pages make 5,000 series. With 2 million customers, 10
billion are possible.

### A year of one series

One machine's eight days of processor readings, repeated for a year at one
reading every 10 s.

| Read | Bytes | Time to draw |
| --- | --- | --- |
| Every point, packed | 4,056,179 | 256 ms |
| 8,760 hourly values | 280,320 | 0.227 ms |

Over every machine, 182,489 hours had at least ten readings. 1,994 of them
touched 90%, and 875 of those had an average under 50%.

![One machine's hourly highest against its hourly average](charts/hidden.svg)

### The p99 of a service

13,142,624 calls reached 857 services with at least ten pods and 1,000 calls. For
each service we computed the true p99 of all its calls and three guesses from
its pods. A guess is close when it is within 10% of the truth.

| Guess | Close | Too low | Too high | Lowest ratio | Middle | Highest |
| --- | --- | --- | --- | --- | --- | --- |
| Average of the pods' p99 | 21% | 54% | 25% | 0.03 | 0.86 | 234 |
| Highest pod's p99 | 3% | 0% | 97% | 1 | 3.5 | 9,440 |
| Merged counts | 100% | 0% | 0% | 0.998 | 1.01 | 1.02 |

![How often each way came within 10% of the true p99](charts/p99.svg)

### One database down

The database service with the most calls, 363,635 of them, was the starting
point. We followed the calls backwards, skipping calls between databases.

| | Count |
| --- | --- |
| Services in the file | 17,142 |
| Call it directly | 2,972 |
| Call it, or call a service that does | 6,934 (40%) |
| Traces that touch it | 3.92% of 2,141,174 |

### What these numbers do not show

- The year is one machine's eight days, repeated. A real year has trends and
  changes that pack less well.
- A pod is Alibaba's `dminstanceid`. The call file is three minutes long, so a
  pod with few calls there has a rough p99 of its own.
- `rt` is in whole milliseconds, so a fast call reads as 0 or 1 ms.
- The memory of a series was measured in Bun's heap. A store in Go or C keeps
  a name in fewer bytes, but still keeps one for each series.
