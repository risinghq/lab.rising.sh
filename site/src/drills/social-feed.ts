import { percent, whole, type Sim } from "./sim.ts";

const MINUTES = 30;
const POSTS = 350;
const FOLLOWERS = 200;
const OPENS = 14_000;
const IDS_PER_WORKER = 25_000;
const LOOKUPS_PER_MACHINE = 100_000;
const STAR = { minute: 5, followers: 20_000_000, rush: 4 };
const FINAL = { minute: 15, ids: 12_000_000, largest: 900_000 };
const PATIENCE = 10;

const NEVER = Number.POSITIVE_INFINITY;

/**
 * What changes with the border between copied and gathered accounts: the share of all ids
 * that the gathered ones would have cost, how many of them a person follows, and the share
 * of their lookups that a server's memory answers.
 */
const BORDERS = [
  { above: NEVER, label: "Never, copy every post", ids: 0, followed: 0, kept: 0 },
  { above: 1_000_000, label: "Above 1 million followers", ids: 0.1, followed: 3, kept: 0.95 },
  { above: 100_000, label: "Above 100,000 followers", ids: 0.25, followed: 12, kept: 0.9 },
  { above: 10_000, label: "Above 10,000 followers", ids: 0.45, followed: 45, kept: 0.6 },
  { above: 0, label: "Always, copy nothing", ids: 1, followed: FOLLOWERS, kept: 0.1 },
];

export const socialFeed: Sim<"border" | "workers" | "machines" | "memory"> = {
  title: "Survive the star's post",
  story:
    "It is evening. An account with 20 million followers posts, and everybody opens the app. Ten minutes later a final ends, and forty sports accounts post at once.",
  minutes: MINUTES,
  secondsPerPoint: 10,
  events: [
    {
      minute: STAR.minute,
      label: "The star posts, and twice as many people open their feed for 4 minutes",
    },
    {
      minute: FINAL.minute,
      label: "The final ends: 40 accounts with up to 900,000 followers post",
    },
  ],
  budget: 20,
  knobs: [
    {
      id: "border",
      label: "Gather an account's posts on read",
      note: "All other posts are copied to the list of each follower.",
      options: BORDERS.map(({ label }, value) => ({ value, label })),
      start: 0,
    },
    {
      id: "workers",
      label: "Workers that copy",
      note: "Each one adds 25,000 ids a second to the lists. That leaves room for the other work on the same Redis.",
      options: [
        { value: 2, label: "2", cost: 4 },
        { value: 4, label: "4", cost: 8 },
        { value: 8, label: "8", cost: 16 },
        { value: 40, label: "40", cost: 80 },
      ],
      start: 1,
    },
    {
      id: "machines",
      label: "Machines that hold the lists",
      note: "Each one answers 100,000 lookups a second.",
      options: [
        { value: 1, label: "1", cost: 8 },
        { value: 2, label: "2", cost: 16 },
        { value: 4, label: "4", cost: 32 },
        { value: 8, label: "8", cost: 64 },
      ],
      start: 0,
    },
    {
      id: "memory",
      label: "A server keeps a gathered list in its memory for",
      note: "It asks nobody until the time is over, and it does not hear of a new post.",
      options: [
        { value: 0, label: "Not at all" },
        { value: 5, label: "5 seconds" },
        { value: 60, label: "1 minute" },
      ],
      start: 0,
    },
  ],
  facts: [
    "10 million posts a day are 116 a second, and 50 million people who open the feed 8 times are 4,600 opens a second. We assume three times as much in the evening.",
    "An author has 200 followers on average, so 350 posts a second are 70,000 ids a second.",
    "We assume how the followers are spread: accounts above 1 million cause 10% of all ids, above 100,000 they cause 25%, and above 10,000 they cause 45%. A person follows 3, 12 and 45 of them.",
    "We assume how often a server already has a gathered list: 95%, 90% and 60% for those three borders, and 10% when it gathers everything, because few people share an ordinary account.",
  ],

  run({ border, workers, machines, memory }) {
    const { above, ids: gathered, followed, kept } = BORDERS[border]!;
    const copies = workers * IDS_PER_WORKER;
    const limit = machines * LOOKUPS_PER_MACHINE;
    const lists = above === 0 ? 0 : 1;
    const lookups = lists + followed * (memory === 0 ? 1 : 1 - kept);

    const delayLine: number[] = [];
    const lookupLine: number[] = [];
    let queue = 0;
    let longest = 0;
    let starDelay = memory;
    let failed = 0;
    let opened = 0;

    for (let t = 0; t < MINUTES * 60; t++) {
      queue += POSTS * FOLLOWERS * (1 - gathered);
      if (t === STAR.minute * 60 && STAR.followers <= above) {
        queue += STAR.followers;
        starDelay = queue / copies;
      }
      if (t === FINAL.minute * 60 && FINAL.largest <= above) queue += FINAL.ids;
      const delay = queue / copies;
      longest = Math.max(longest, delay);
      queue = Math.max(0, queue - copies);

      const since = t / 60 - STAR.minute;
      const opens = OPENS * (since >= 0 && since < STAR.rush ? 2 : 1);
      const asked = opens * lookups;
      opened += opens;
      failed += opens * (1 - Math.min(1, limit / asked));

      if (t % 10 === 0) {
        delayLine.push(delay);
        lookupLine.push(asked);
      }
    }

    const refused = failed / opened;
    return {
      lines: [
        {
          label: "Until a post is in every list",
          unit: "seconds",
          points: delayLine,
          limit: { value: PATIENCE, label: "what people accept" },
        },
        {
          label: "Lookups for the feeds",
          unit: "a second",
          points: lookupLine,
          limit: { value: limit, label: "what your machines answer" },
        },
      ],
      checks: [
        {
          id: "star",
          label: "The star's followers can see the post within 10 seconds",
          pass: starDelay <= PATIENCE,
          seen: `The last of them could see it after ${whole(starDelay)} seconds.`,
        },
        {
          id: "others",
          label: "A friend's post is in every list within 10 seconds, all evening",
          pass: longest <= PATIENCE,
          seen:
            longest < 1
              ? "The copies never waited for a second."
              : `At the worst moment it waited for ${whole(longest)} seconds behind other copies.`,
        },
        {
          id: "feeds",
          label: "Feeds open: at most 1 in 1,000 fails",
          pass: refused <= 0.001,
          seen:
            refused === 0
              ? `Every feed opened. One feed took ${lookups === 1 ? "1 lookup" : `${lookups.toLocaleString("en", { maximumFractionDigits: 1 })} lookups`}.`
              : `${percent(refused)} of the feeds did not open.`,
        },
      ],
    };
  },
};
