import { percent, whole, type Sim } from "./sim.ts";

const MINUTES = 40;
const USUAL = 15;
const CROWD = 60;
const NEWS = { from: 5, to: 25 };
const TOKENS = 400;
const START_SECONDS = 300;
const FAULT = { from: 15, to: 20 };
const GIVES_UP = 30;
const FIRST_WORD = 5;
const READABLE = 15;
const NO_LIMIT = Number.POSITIVE_INFINITY;

/** Tokens a second for one answer. Each answer more on the GPU slows all of them a little. */
const speedOf = (places: number) => 100 / (1 + places / 32);

export const aiServing: Sim<"gpus" | "extra" | "places" | "queue"> = {
  title: "Survive the newspaper",
  story:
    "Fifteen people a second ask your model a question. Then a newspaper writes about you, and sixty do. Another GPU needs 5 minutes to start.",
  minutes: MINUTES,
  secondsPerPoint: 20,
  events: [
    { minute: NEWS.from, label: "The article appears: 60 questions a second" },
    { minute: FAULT.from, label: "One GPU fails for 5 minutes" },
    { minute: NEWS.to, label: "The crowd has gone" },
  ],
  budget: 100,
  knobs: [
    {
      id: "gpus",
      label: "GPUs that always run",
      note: "You pay for them day and night.",
      options: [
        { value: 2, label: "2", cost: 20 },
        { value: 4, label: "4", cost: 40 },
        { value: 6, label: "6", cost: 60 },
        { value: 8, label: "8", cost: 80 },
        { value: 12, label: "12", cost: 120 },
      ],
      start: 1,
    },
    {
      id: "extra",
      label: "GPUs that start when people wait",
      note: "They are ready after 5 minutes, and you pay for a few hours.",
      options: [
        { value: 0, label: "None" },
        { value: 4, label: "4", cost: 16 },
        { value: 8, label: "8", cost: 32 },
      ],
      start: 0,
    },
    {
      id: "places",
      label: "Answers that one GPU writes at once",
      note: "More at once means more words in total, and fewer for each person.",
      options: [
        { value: 8, label: "8" },
        { value: 32, label: "32" },
        { value: 64, label: "64" },
        { value: 256, label: "256" },
      ],
      start: 0,
    },
    {
      id: "queue",
      label: "People who may wait for a place",
      note: "Anybody else is told at once to try again later.",
      options: [
        { value: 20, label: "20" },
        { value: 100, label: "100" },
        { value: 1_000, label: "1,000" },
        { value: NO_LIMIT, label: "No limit" },
      ],
      start: 3,
    },
  ],
  facts: [
    "An answer has 400 tokens, as in the questions. A token is a word or a part of one.",
    "We assume how a GPU slows down: 80 tokens a second for each of 8 answers, 50 for 32, 33 for 64 and 11 for 256. In total that is 640, 1,600, 2,133 and 2,844.",
    "We assume that a person leaves after 30 seconds without a word, and that 15 tokens a second read well.",
    "A finished answer makes room for a new one at once. The model counts people as a steady flow, so it leaves out the small waves of a real day.",
  ],

  run({ gpus, extra, places, queue }) {
    const speed = speedOf(places);
    const answersPerGpu = (speed * places) / TOKENS;
    const waitLine: number[] = [];
    const askedLine: number[] = [];
    const rateLine: number[] = [];
    let waiting = 0;
    let ready = Number.POSITIVE_INFINITY;
    let longest = 0;
    let asked = 0;
    let turnedAway = 0;

    for (let t = 0; t < MINUTES * 60; t++) {
      const minute = t / 60;
      const arriving = minute >= NEWS.from && minute < NEWS.to ? CROWD : USUAL;
      const broken = minute >= FAULT.from && minute < FAULT.to ? 1 : 0;
      const rate = (gpus + (t >= ready ? extra : 0) - broken) * answersPerGpu;

      asked += arriving;
      waiting = Math.max(0, waiting + arriving - rate);
      if (waiting > 0) ready = Math.min(ready, t + START_SECONDS);
      const room = Math.min(queue, rate * GIVES_UP);
      turnedAway += Math.max(0, waiting - room);
      waiting = Math.min(waiting, room);

      const wait = waiting / rate;
      longest = Math.max(longest, wait);
      if (t % 20 === 0) {
        waitLine.push(wait);
        askedLine.push(arriving);
        rateLine.push(rate);
      }
    }

    const lost = turnedAway / asked;
    return {
      lines: [
        {
          label: "Wait for the first word",
          unit: "seconds",
          points: waitLine,
          limit: { value: FIRST_WORD, label: "what people accept" },
        },
        { label: "Questions that arrive", unit: "a second", points: askedLine },
        { label: "Answers that your GPUs can finish", unit: "a second", points: rateLine },
      ],
      checks: [
        {
          id: "first",
          label: "The first word comes within 5 seconds",
          pass: longest <= FIRST_WORD,
          seen:
            longest >= GIVES_UP - 0.5
              ? "People waited for 30 seconds and left."
              : `The longest wait was ${whole(longest)} seconds.`,
        },
        {
          id: "speed",
          label: "Words come as fast as people read: 15 tokens a second",
          pass: speed >= READABLE,
          seen: `Each person got ${whole(speed)} tokens a second.`,
        },
        {
          id: "served",
          label: "At least 9 of 10 people get an answer",
          pass: lost <= 0.1,
          seen: lost === 0 ? "Everybody got one." : `${percent(lost)} got none.`,
        },
      ],
    };
  },
};
