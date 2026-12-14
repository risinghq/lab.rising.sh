/** Who talks with whom. Every process of the bench can work it out alone. */

/** Everybody, unless a trial asks for fewer. A multiple of 1,000. */
export const PEOPLE = Number(Bun.env.PEOPLE ?? 100_000);

/** Messages in every conversation before the bench starts. */
export const OLD_MESSAGES = 8;

/** Of 100 people, how many have the app connected. */
const ONLINE = 48;

/** A person is in about 25 pairs, four groups of 20 and one group of 500. */
export const KINDS = {
  pair: { members: 2, conversations: PEOPLE * 12.5 },
  group: { members: 20, conversations: PEOPLE / 5 },
  bigGroup: { members: 500, conversations: PEOPLE / 500 },
};

export type Kind = keyof typeof KINDS;
export const KIND_NAMES = Object.keys(KINDS) as Kind[];

/** The first and the last conversation of a kind. */
export function idsOf(kind: Kind): [first: number, last: number] {
  const { pair, group, bigGroup } = KINDS;
  const groups = pair.conversations + group.conversations;
  if (kind === "pair") return [1, pair.conversations];
  if (kind === "group") return [pair.conversations + 1, groups];
  return [groups + 1, groups + bigGroup.conversations];
}

const isOnline = (person: number) => (person * 7919) % 100 < ONLINE;

/** The connected people, or those among the first so many. */
export const onlineOf = (people = PEOPLE) =>
  Array.from({ length: people }, (_, i) => i + 1).filter(isOnline);
