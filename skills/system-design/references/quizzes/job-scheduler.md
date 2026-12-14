---
topic:
  title: Job scheduler
  summary: Run millions of jobs at their time, on workers that die, without running a bill twice.
  group: scale
  order: 4
concepts: [queues-and-retries, idempotent-payments, atomic-check-and-set]
questions:
  - id: due
    ask: 50 million jobs wait for their time. Each second you need those that are due. How do you find them?
    options:
      - text: Look at every job each second.
        why: It reads 50 million rows to find a few hundred.
      - text: An index on the time they are due, and ask for everything before now.
        right: true
        why: >-
          The due jobs stand together at the front of the index. "Before now" also finds the jobs
          from a minute when the scheduler was down.
      - text: A timer in memory for each job.
        why: A restart forgets all 50 million timers.
  - id: two-schedulers
    ask: >-
      You run two schedulers, so that one can fail. Both see the same due job. What prevents two
      runs?
    options:
      - text: Scheduler A takes even ids, and B takes odd ones.
        why: When B fails, half of the jobs stop. That is what the second one was for.
      - text: Start the second scheduler only when the first is down.
        why: A scheduler that hangs for a minute looks dead. Then it wakes up, and both run.
      - text: Each claims a job with one change that works only while the job is unclaimed.
        right: true
        why: The second change finds the job claimed and changes nothing. Both work all day, and either can fail.
  - id: lease
    ask: >-
      A claim lasts 60 seconds. One job needs 5 minutes. What happens, and what do you do?
    options:
      - text: >-
          After 60 seconds another worker starts it too. The worker must extend its claim while it
          runs.
        right: true
        why: >-
          A worker that extends every 20 seconds keeps the job. One that has died stops extending,
          and its job is free after a minute. With one claim for the whole machine, 500 jobs on it
          need one write and not 500.
      - text: Nothing. The claim ends, and the worker works on.
        why: A claim that ends means that the job is free. A second worker takes it.
      - text: The job is stopped after 60 seconds, so make claims last a day.
        why: When a worker dies, its job then waits for up to a day.
  - id: bill
    ask: >-
      A job charges customers on the first of the month. Its worker dies in the middle, after
      3,100 of 8,000 customers. The job runs again. What must be true?
    options:
      - text: The second run begins at number 3,101, as the log says.
        why: The worker may have charged number 3,101 and died before it wrote the line.
      - text: Each charge has a key made of the customer and the month.
        right: true
        why: The second run can begin at the first customer. A charge with a known key is not made again.
      - text: The job is not repeated, and a person looks at it.
        why: Customer 8,000 waits for a person, every time a worker dies.
  - id: midnight
    ask: >-
      400,000 daily jobs are set to midnight, and the rest of the day is quiet. What do you
      suggest?
    options:
      - text: Enough workers to run them all at midnight.
        why: They would stand idle for 23 hours a day.
      - text: Move them all to 3 in the morning.
        why: It is the same peak three hours later.
      - text: >-
          Spread them over an hour by the job's id, unless the owner says that the minute matters.
        right: true
        why: >-
          400,000 in an hour are 111 a second. The id gives each job the same minute every night.
          Most people wrote midnight and meant "once a night".
---
