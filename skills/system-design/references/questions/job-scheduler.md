---
title: Job scheduler
level: intermediate
summary: Run millions of jobs at the time they were planned for, although the machines that run them may stop at any moment.
brief: >-
  Other teams hand you work for later. Send this reminder on Friday at 9. Make
  this report every night. Charge all customers on the first of the month. Your
  service starts each job when its time comes, on one of many machines, and
  makes sure that it finishes. Design the planning and the running.
scale:
  - figure: 50M
    label: jobs are waiting for their time
  - figure: 2,000
    label: jobs are due in an average second
  - figure: 400K
    label: jobs are due exactly at midnight
  - figure: 1s to 2h
    label: is how long a job runs
functional:
  - Plan a job for one time, or again and again.
  - Cancel a job that has not started.
  - Show if a job ran, when, and how it ended.
nonFunctional:
  - A job starts within a few seconds of its time.
  - No job is forgotten, even when the scheduler was down at its time.
  - A job that was started finishes, even when its machine dies.
  - A job may run a second time after a failure. It must be able to bear that.
outOfScope:
  - Jobs that wait for the result of other jobs.
  - Keeping the code of one team away from another's.
  - Choosing a machine by its memory or processor.
  - A page to build jobs with the mouse.
concepts:
  - queues-and-retries
  - atomic-check-and-set
  - idempotent-payments
lesson: job-scheduler
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the service must do, in three to five short sentences. Cover a
      job that runs once, a job that comes back every night, and what a team can
      find out afterwards.
    points:
      - id: plan-once
        required: true
        text: A job with one time.
        ask: A team wants to remind a customer next Friday. What do they tell your service?
        answer: What to run, with which values, and at what time.
      - id: plan-often
        required: true
        text: A job that comes back.
        ask: Another team makes a report every night. Do they have to call you every day?
        answer: No. A job can have a rule, such as every day at 2, and each run plans the next one.
      - id: see-runs
        required: true
        text: What a team can find out afterwards.
        ask: It is morning, and the report is not there. What does the team want to know from you?
        answer: If the job ran, when it started, and how it ended.
      - id: cancel
        required: false
        text: Takes a job back.
        answer: A job that has not started can be cancelled. One that is running finishes.
  - kind: non-functional
    minutes: 3
    prompt: >-
      Say how well the service must work, with a number where you can. Cover how
      late a job may start, what happens to a job whose time passed while you
      were down, and what you promise about a job that broke off in the middle.
    points:
      - id: how-late
        required: true
        text: A limit for the delay.
        ask: A job is planned for 9:00:00. How late may it start?
        answer: Within 5 seconds for nearly every job. At midnight, when very many are due, a team can allow more.
      - id: never-forgotten
        required: true
        text: What happens to a job whose moment has passed.
        ask: Your scheduler is down from 8:55 to 9:05. What about the job for 9:00?
        answer: It runs at 9:05. Late is allowed, and never is not.
      - id: once-or-more
        required: true
        text: What is promised about a job that breaks off.
        ask: A machine dies in the middle of a job. Do you run the job again? What does that mean for the people who write jobs?
        answer: It runs again, so each job runs at least once. Its authors must write it so that a second run does no harm.
        concept: queues-and-retries
      - id: size
        required: false
        text: The waiting jobs in bytes.
        answer: 50 million jobs of 500 bytes are 25 GB. One Postgres holds that, and 2,000 starts a second are little for it when each transaction takes many jobs. The harder number is how many jobs run at once, 2,000 a second times the seconds that each one needs.
        concept: capacity-arithmetic
  - kind: entities
    minutes: 2
    prompt: >-
      Name each thing the service must remember, and what it holds. Cover the
      field the scheduler looks at all day, where last night's result is kept,
      and who is working on tonight's job.
    points:
      - id: job
        required: true
        text: A job, with the time of its next run.
        ask: What do you store about a job? Which field does the scheduler look at all day?
        answer: "Job: id, team, what to run, values, rule for repeating, time of the next run, state. An index on the time of the next run."
      - id: run
        required: true
        text: Each attempt, with the machine that has it.
        ask: A job runs every night. Where do you keep last night's result, and who is working on tonight's?
        answer: "Run: job, planned time, try number, worker, start, end, result. Worker: id, and the time until which it counts as alive."
  - kind: api
    minutes: 4
    prompt: >-
      Give the call that plans a job and the call that shows how it went, with
      what goes in and what comes back. Say what happens when the first one is
      sent twice.
    points:
      - id: plan-call
        required: true
        text: Planning a job, and a repeat of the call.
        ask: Write the call that plans a job. The caller gets no answer and tries again. How many jobs are there?
        answer: POST /jobs with what to run, the values, a time or a rule, and a key. It returns 201. The same key returns the same job.
        concept: resource-apis
      - id: runs-call
        required: true
        text: Reading how it went.
        ask: How does a team ask what happened last night?
        answer: GET /jobs/{id}/runs returns the newest runs, with their start, end and result.
        concept: resource-apis
      - id: cancel-call
        required: false
        text: Cancelling, and the case that is too late.
        answer: DELETE /jobs/{id} returns 204, or 409 if the job is already running.
        concept: resource-apis
  - kind: design
    title: Start on time
    minutes: 6
    scenario: >-
      50 million jobs are waiting. Two schedulers run, so that one may fail. At
      9:00 a reminder for a patient is due.
    prompt: >-
      Say how a scheduler finds the due jobs among 50 million, and what exactly
      it asks, also after ten minutes of being down. Then say what happens when
      both schedulers see the reminder at once.
    points:
      - id: index-on-time
        required: true
        text: The due jobs are found without reading all of them.
        ask: Every second you need the few thousand jobs whose time has come. How do you find them among 50 million?
        answer: An index sorted by the time of the next run. The scheduler reads from its beginning and stops at the first job that is not due yet.
      - id: everything-before-now
        required: true
        text: The question that the scheduler asks about time.
        ask: Both schedulers were down from 8:55 to 9:05. Which jobs does the first one ask for when it is back?
        answer: All jobs whose time is before now, not only those of this second. So the missed ones are the first in the list.
      - id: one-takes-it
        required: true
        text: Two schedulers do not start the same job.
        ask: Both schedulers see the reminder in the same moment. What makes sure that the patient gets one?
        answer: One conditional change, which turns the state from waiting to taken only if it is still waiting. The database lets one of them win. SELECT … FOR UPDATE SKIP LOCKED does the same for many jobs at once.
        concept: atomic-check-and-set
      - id: hand-to-queue
        required: false
        text: Starting and running are separate.
        answer: The scheduler only writes down that a run is due. Workers take it from there, so a job of two hours does not hold up the scheduler. The table of runs can be that queue.
        concept: queues-and-retries
  - kind: design
    title: Run it to the end
    minutes: 5
    scenario: >-
      A worker has taken a job that usually needs five minutes. After two minutes
      the machine loses power. Nobody tells you.
    prompt: >-
      Say how you find out that nobody is working on this job any more, and how
      soon. Then say how a healthy worker keeps a job that takes longer than
      that.
    points:
      - id: lent-for-a-time
        required: true
        text: A worker has a job only for a limited time.
        ask: How do you find out that this job has nobody any more?
        answer: The worker gets the job for 60 seconds. When that time is over and nothing was heard, the job is free again and another worker takes it.
        concept: queues-and-retries
      - id: still-alive
        required: true
        text: A long job is not taken from a healthy worker.
        ask: The limit is 60 seconds, and the job needs five minutes. How does a healthy worker keep it?
        answer: The worker reports every 20 seconds, and each report moves the limit to 60 seconds from then. One report for the whole machine is enough for all the jobs it runs.
        concept: queues-and-retries
      - id: stop-trying
        required: false
        text: A job that always fails comes to an end.
        answer: After five tries the run is marked as failed and the team gets a message. Otherwise it would take a worker forever.
        concept: queues-and-retries
  - kind: design
    title: Every night at two
    minutes: 4
    scenario: >-
      A report runs every night at 2. Last night it needed 26 hours, because a
      disk was slow.
    prompt: >-
      Say when the next run is written down, and what happens if the server
      stops at that moment. Then say what you do at 2 o'clock while the last run
      is still working.
    points:
      - id: plan-the-next
        required: true
        text: Where the next run comes from.
        ask: When is the run of tomorrow written down, and by whom? What if the server stops right then?
        answer: The scheduler sets the next time in the same transaction in which it starts this run. So there is always exactly one next time.
      - id: do-not-overlap
        required: true
        text: What happens when the last run is still working.
        ask: It is 2 o'clock again, and the run of yesterday is not finished. What do you do?
        answer: The job says which it wants. By default the new run waits until the old one is done, and no more than one waits.
      - id: local-time
        required: false
        text: Knows that some nights have no 2 o'clock.
        answer: Store the rule with the time zone of the team and work out each next time from it. When the clocks change, 2:30 may come twice or not at all. A job that runs every hour counts on UTC, or it misses an hour that night.
  - kind: deep-dive
    title: Died after 3,100 customers
    minutes: 5
    prompt: >-
      On the first of the month a job charges 8,000 customers. After 3,100 of
      them the machine dies, and another worker starts the job again. What
      happens to the first 3,100, and how should this job be written?
    points:
      - id: starts-from-zero
        required: true
        text: Says what a second run does by itself.
        ask: What does the new worker know about the first run? Who is charged now?
        answer: Nothing. The job starts with the first customer, and 3,100 people pay twice.
        concept: idempotent-payments
      - id: key-for-each
        required: true
        text: Each charge can be recognised.
        ask: How can the second run go through all 8,000 and still charge nobody twice?
        answer: Each charge has a key made of the customer and the month. The payment service returns the old result for a key that it knows.
        concept: idempotent-payments
      - id: smaller-jobs
        required: false
        text: Cuts the job into parts.
        answer: One job makes 80 jobs of 100 customers. A failure then repeats 100 at most, and many workers share the work.
  - kind: deep-dive
    title: The worker that came back
    minutes: 5
    prompt: >-
      A worker has a job for 60 seconds. Its machine freezes for two minutes, and
      then goes on as if nothing had happened. By now a second worker has the
      same job. Both write the result. What can go wrong, and how do you prevent
      it?
    points:
      - id: both-believe
        required: true
        text: Says why the first worker does not stop.
        ask: What does the first worker believe when it wakes up? Could it have checked?
        answer: It believes that the job is still its own. It can freeze right after any check, so a check by the worker is not enough.
        concept: atomic-check-and-set
      - id: number-for-each-try
        required: true
        text: The store refuses the old worker.
        ask: The first worker writes its result now. Who can notice that it is too late, and by what?
        answer: Each time a job is taken it gets a higher number. The worker sends it with every write, and the store accepts only the newest number.
        concept: atomic-check-and-set
      - id: outside-effects
        required: false
        text: Sees what the number cannot protect.
        answer: A mail that the old worker sends is gone. Work outside of our store needs a key that the other side checks.
        concept: idempotent-payments
  - kind: deep-dive
    title: Midnight
    minutes: 4
    prompt: >-
      400,000 jobs are planned for exactly 0:00, because "every day" means
      midnight to most people. The schedulers find them in less than a minute, but
      your workers can start only 2,500 a second. The reminders for 0:01 start late
      every night. What do you do?
    points:
      - id: how-long
        required: true
        text: Says how long the pile lasts.
        ask: How long do you need for the midnight jobs? What happens to the jobs that come after them?
        answer: At 2,500 starts a second, 160 seconds if nothing else came. The usual 2,000 a second leave only 500 for the pile, so about 13 minutes. Everything that is due in that time stands behind them, in front of the workers.
        concept: capacity-arithmetic
      - id: spread-them
        required: true
        text: Not all of them need to start at midnight.
        ask: Ask the teams what they mean by "every day". What can you do with the answer?
        answer: Most of them only need it some time in the night. Spread those over an hour, at a minute worked out from the id of the job. That is 111 a second.
      - id: exact-ones-first
        required: false
        text: The few exact ones go first.
        answer: A job can say if its time is exact or if it may wait. Schedulers and workers take the exact ones first, so the pile only delays jobs that may wait.
        concept: queues-and-retries
---

**Postgres** has every job with the time of its next run. Two **schedulers** look
for jobs that are due and write a run for each. **Workers** take the runs that
nobody has. So the table of runs is the queue, and there is no second store that
could disagree with it.

```mermaid
flowchart LR
  T[Teams] -->|plan, cancel, read| A[Job service]
  A --> PG[(Postgres: jobs, runs, workers)]
  S1[Scheduler 1] -->|due before now, write a run| PG
  S2[Scheduler 2] -->|due before now, write a run| PG
  W[Workers] -->|take free runs| PG
  W -->|alive, result, try number| PG
```

## Starting a job

Each second a scheduler reads the jobs whose time is before now, from an index
on that time. One transaction takes up to a thousand of them, writes a run for
each, and sets the next time of those that repeat. Rows that the other scheduler
has locked are skipped. If the scheduler dies in the middle, nothing of the
transaction stays, and the next round finds the same jobs.

## Running it

A worker takes free runs, the exact ones first, and each one gets a higher try
number. The machine has one row that says until when it counts as alive. It moves
that time every 20 seconds to 60 seconds from then. If it goes silent, all its
runs are free again. The store refuses a result with an old number.

## Jobs that repeat

The next time comes from the rule and the team's time zone. A rule in hours
counts on UTC. If the last run is still working, the new one waits.

## When something fails

If one scheduler stops, the other does all the work. If both stop, jobs start
late, and none is lost. The database has a copy on a second machine, which takes over. If a worker dies, its job starts again after a minute at
most. A job that fails five times stops, and its team hears about it. An alarm
watches how late the oldest due job is.

## Trade-offs

- A job may run twice. Its author has to think of that, and the keys help.
- One Postgres is enough for about four times our 2,000 starts a second, because
  workers take at most 8,600 to 10,100 runs a second from it. Above that we would
  split the jobs by id, with two schedulers for each part.
- A limit of 60 seconds finds a dead worker in a minute. A shorter one takes jobs
  from workers that were only slow.
