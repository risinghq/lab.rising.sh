import { whole, type Sim } from "./sim.ts";

const MINUTES = 100;
const MIDNIGHT = 5;
const REPORTS_DUE = 95;
const NIGHTLY = 120_000;
const ORDINARY = 10;
const SECONDS_PER_JOB = 2;
const LONG = { running: 5, seconds: 240 };
const CRASH = { minute: 20, back: 25, share: 0.1 };
const STALL = { minute: 40, seconds: 20 };
const MAIL = { from: 55, to: 58, share: 0.2 };

const retries = (seconds: number[], label: string) => ({ seconds, label });

/** The waits before each of the five tries that follow a failed one. */
const RETRIES = [
  retries([1, 1, 1, 1, 1], "At once"),
  retries([10, 10, 10, 10, 10], "After 10 seconds"),
  retries([10, 20, 40, 80, 160], "After 10 seconds, then twice as long each time"),
];

export const jobScheduler: Sim<"workers" | "spread" | "claim" | "extend" | "retry"> = {
  title: "Get through midnight",
  story:
    "It is 23:55. At midnight 120,000 nightly jobs are due, and their owners need them by 01:30. In the same night a machine dies, the network stalls and the mail provider goes down.",
  minutes: MINUTES,
  secondsPerPoint: 30,
  events: [
    { minute: MIDNIGHT, label: "Midnight: 120,000 nightly jobs" },
    {
      minute: CRASH.minute,
      label: "A machine dies with a tenth of the workers. It is back after 5 minutes",
    },
    { minute: STALL.minute, label: "The network stalls for 20 seconds" },
    { minute: MAIL.from, label: "The mail provider is down for 3 minutes" },
  ],
  budget: 50,
  knobs: [
    {
      id: "workers",
      label: "Workers",
      note: "Each one does one job at a time.",
      options: [
        { value: 50, label: "50", cost: 10 },
        { value: 100, label: "100", cost: 20 },
        { value: 200, label: "200", cost: 40 },
        { value: 450, label: "450", cost: 90 },
      ],
      start: 1,
    },
    {
      id: "spread",
      label: "Spread the nightly jobs over",
      note: "The job's id decides its minute, so it is the same every night.",
      options: [
        { value: 0, label: "Nothing, all at midnight" },
        { value: 10, label: "10 minutes" },
        { value: 60, label: "1 hour" },
        { value: 240, label: "4 hours" },
      ],
      start: 0,
    },
    {
      id: "claim",
      label: "A worker's claim on a job lasts",
      note: "When it is over, the job is free for another worker.",
      options: [
        { value: 10, label: "10 seconds" },
        { value: 60, label: "1 minute" },
        { value: 600, label: "10 minutes" },
        { value: 3_600, label: "1 hour" },
      ],
      start: 3,
    },
    {
      id: "extend",
      label: "A worker extends its claim while it works",
      note: "It asks three times in each claim. It cannot ask while the network stalls.",
      options: [
        { value: 0, label: "No" },
        { value: 1, label: "Yes" },
      ],
      start: 0,
    },
    {
      id: "retry",
      label: "A job that failed tries again",
      note: "After five more tries it is given up, and a person has to look at it.",
      options: RETRIES.map(({ label }, value) => ({ value, label })),
      start: 0,
    },
  ],
  facts: [
    "We assume that a job takes 2 seconds, that 10 other jobs a second are due all night, and that 5 long jobs of 4 minutes always run.",
    "We assume that 1 job in 5 sends mail. A mail that fails costs the worker almost no time.",
    "A job counts as late when it starts more than a minute after the minute it was given.",
    "When a claim ends too early, another worker starts the same job, and then another, until the first one is done.",
  ],

  run({ workers, spread, claim, extend, retry }) {
    const lost = claim < LONG.seconds && !extend;
    const stalled = extend === 1 && claim <= STALL.seconds;
    // Without an extension, a long job is started again each time its claim ends.
    const copies = lost ? Math.ceil(LONG.seconds / claim) : 1;
    const pickedUp = claim;
    const waits = RETRIES[retry]!.seconds;

    const waitingLine: number[] = [];
    const busyLine: number[] = [];
    const failedLine: number[] = [];
    const tries: number[][] = [];
    let waiting = 0;
    let nightly = NIGHTLY;
    let latest = 0;
    let doneAt = Number.POSITIVE_INFINITY;
    let givenUp = 0;

    for (let t = 0; t < MINUTES * 60; t++) {
      const minute = t / 60;
      const started = minute >= MIDNIGHT;
      const due = !started
        ? 0
        : spread === 0
          ? nightly
          : Math.min(nightly, NIGHTLY / (spread * 60));
      nightly -= due;
      waiting += ORDINARY + due;

      const alive =
        minute >= CRASH.minute && minute < CRASH.back ? workers * (1 - CRASH.share) : workers;
      const held = Math.min(alive, LONG.running * copies);
      const rate = (alive - held) / SECONDS_PER_JOB;
      const run = Math.min(waiting, rate);
      latest = Math.max(latest, rate === 0 ? Number.POSITIVE_INFINITY : waiting / rate);
      waiting -= run;
      if (nightly <= 0 && waiting < 1 && doneAt === Number.POSITIVE_INFINITY) doneAt = minute;

      const down = minute >= MAIL.from && minute < MAIL.to;
      const again = tries[t] ?? [];
      let failed = 0;
      if (down) {
        const jobs = [run * MAIL.share, ...waits.map((_, n) => again[n] ?? 0)];
        jobs.forEach((count, n) => {
          failed += count;
          if (n === waits.length) givenUp += count;
          else if (count > 0) {
            const next = (tries[t + waits[n]!] ??= []);
            next[n] = (next[n] ?? 0) + count;
          }
        });
      }

      if (t % 30 === 0) {
        waitingLine.push(waiting);
        busyLine.push(held + run * SECONDS_PER_JOB);
        failedLine.push(failed);
      }
    }

    return {
      lines: [
        { label: "Jobs that are due and wait", unit: "jobs", points: waitingLine },
        {
          label: "Workers that are busy",
          unit: "workers",
          points: busyLine,
          limit: { value: workers, label: "all you have" },
        },
        { label: "Mails that fail", unit: "a second", points: failedLine },
      ],
      checks: [
        {
          id: "late",
          label: "Every job starts within a minute of its time",
          pass: latest <= 60,
          seen:
            latest < 1
              ? "No job waited for a second."
              : latest < 120
                ? `The longest wait was ${whole(latest)} seconds.`
                : `The longest wait was ${whole(latest / 60)} minutes.`,
        },
        {
          id: "done",
          label: "The nightly jobs are done by 01:30",
          pass: doneAt <= REPORTS_DUE,
          seen:
            doneAt === Number.POSITIVE_INFINITY
              ? `At 01:35, ${whole(nightly + waiting)} jobs were still open.`
              : `The last one was done at ${clock(doneAt)}.`,
        },
        {
          id: "twice",
          label: "No job runs twice at the same time",
          pass: !lost && !stalled,
          seen: lost
            ? `A job of 4 minutes was started ${copies} times, because its claim ended.`
            : stalled
              ? "During the 20 seconds without a network, the claims of running jobs ended."
              : "Each running job kept its claim.",
        },
        {
          id: "dead",
          label: "The jobs of the dead machine start again within 2 minutes",
          pass: pickedUp <= 120,
          seen: `Their claims ended after ${pickedUp < 60 ? `${pickedUp} seconds` : `${pickedUp / 60} minute${pickedUp === 60 ? "" : "s"}`} at the latest.`,
        },
        {
          id: "mail",
          label: "Every mail is sent in the end",
          pass: givenUp === 0,
          seen:
            givenUp === 0
              ? "The last tries came after the provider was back."
              : `${whole(givenUp)} mails used up their tries while the provider was down.`,
        },
      ],
    };
  },
};

/** A minute of the run as the time on the wall. The run begins at 23:55. */
function clock(minute: number): string {
  const total = (23 * 60 + 55 + Math.floor(minute)) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
