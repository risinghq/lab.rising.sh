---
topic:
  title: Metrics and alarms
  summary: Collect numbers from 10,000 servers, draw a year in a second, and wake the right person once.
  group: scale
  order: 1
concepts: [capacity-arithmetic, queues-and-retries]
questions:
  - id: volume
    ask: >-
      10,000 servers send 500 numbers each, every 10 seconds. How many values a second is that,
      and how much is a day at 16 bytes each?
    options:
      - text: 500,000 a second, and about 700 GB a day
        right: true
        why: >-
          10,000 × 500 ÷ 10. A day has 86,400 seconds, so 43 billion values. The next question
          is how to make each smaller.
      - text: 5 million a second, and about 7 TB a day
        why: The values come every 10 seconds. Divide by ten.
      - text: 50,000 a second, and about 70 GB a day
        why: 10,000 × 500 is 5 million every 10 seconds, so 500,000 each second.
  - id: labels
    ask: >-
      A team counts requests by country, by page and by customer id. The next day the system is
      out of memory. Why?
    options:
      - text: Requests come too often to be counted.
        why: A count is one number, whether it stands for ten requests or a million.
      - text: Each new mix of labels is a series of its own, and there are 2 million customers.
        right: true
        why: >-
          100 countries × 50 pages are 5,000 series. With 2 million customers there are billions.
          Keep ids in logs, and only labels with few values in metrics.
      - text: The names of the countries are too long.
        why: Names are stored once for each series. The number of series is the problem.
  - id: year
    ask: A chart shows one year of a value that is stored every 10 seconds. It takes 40 seconds to load. Why, and what helps?
    options:
      - text: The browser is slow, so draw on the server.
        why: The server still reads 3 million points for a chart that is 1,000 pixels wide.
      - text: The disks are slow, so keep the year in memory.
        why: That is a lot of memory for charts that people open once a month.
      - text: >-
          It reads 3 million points. Keep hourly values beside them, with the lowest, the highest,
          the sum and the count.
        right: true
        why: >-
          A year has 8,760 hours. The highest value keeps a short peak visible, which an average
          would hide. The exact points can go after two weeks.
  - id: p99
    ask: >-
      Ten servers each report that 99% of their requests take less than some time. How do you get
      this number for all ten together?
    options:
      - text: The average of the ten numbers.
        why: A server with ten requests then counts as much as one with a million.
      - text: The highest of the ten.
        why: It is never too low. One quiet server with a slow minute raises it for all.
      - text: >-
          It cannot be done from those numbers. Let each server count requests by time range, and
          add the counts.
        right: true
        why: Counts can be added. From the sums you read in which range the 99% lies.
  - id: alarm
    ask: >-
      The database is down. 200 services fail, and the person on duty gets 200 calls at 3 in the
      morning. What do you change?
    options:
      - text: Call only for what users feel, and put alarms with one cause into one message.
        right: true
        why: >-
          "Orders fail" is a reason to wake up. The 200 services go into the same message as
          details, and the database stands at the top.
      - text: Switch off alarms at night.
        why: The shop sells nothing until somebody wakes up by themselves.
      - text: Send the 200 alarms to 200 people.
        why: Now everybody is awake, and each believes that someone else looks at it.
---
