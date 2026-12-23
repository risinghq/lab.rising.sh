import { getCollection, type CollectionEntry } from "astro:content";
import skill from "../../skills/system-design/SKILL.md?raw";

export const LEVELS = [
  {
    id: "foundation",
    label: "Foundation",
    blurb: "Start from one service and one store. Take these three in order.",
  },
  {
    id: "intermediate",
    label: "Intermediate",
    blurb:
      "An index, a cache or a queue decides the design. Any order works. For the widest range, take Front page, Job scheduler and Chat first.",
  },
  {
    id: "advanced",
    label: "Advanced",
    blurb:
      "Scarce resources, outside systems and many writers at once. Good ones to begin with are Payments and Ticket booking.",
  },
] as const;

/** One problem on the path: the pages about it, all with its id and its name. */
export interface Stop {
  lesson: CollectionEntry<"lessons">;
  question: CollectionEntry<"questions">;
  experiment: CollectionEntry<"experiments">;
  level: (typeof LEVELS)[number];
  /** Concepts no earlier lesson uses. */
  introduces: CollectionEntry<"concepts">[];
  /** Concepts an earlier lesson already used. */
  buildsOn: CollectionEntry<"concepts">[];
}

/** The problems in the order SKILL.md lists their lessons, under the names it gives them. */
function listedProblems(markdown: string): { id: string; name: string }[] {
  const links = markdown.matchAll(/^- \[([^\]]+)\]\(references\/lessons\/([a-z0-9-]+)\.md\)/gm);
  return [...links].map(([, name, id]) => ({ id: id!, name: name! }));
}

/** What keeps the pages of the problems from being one set with one name each. */
async function mismatches(listed: { id: string; name: string }[]): Promise<string[]> {
  const titled = {
    lesson: await getCollection("lessons"),
    question: await getCollection("questions"),
    experiment: await getCollection("experiments"),
  };
  const drills = new Set((await getCollection("quizzes")).map((quiz) => quiz.id));
  const ids = listed.map(({ id }) => id);
  return [
    ...ids.filter((id, i) => ids.indexOf(id) !== i).map((id) => `it lists "${id}" twice`),
    ...ids.filter((id) => !drills.has(id)).map((id) => `"${id}" has no quiz`),
    ...Object.entries(titled).flatMap(([kind, entries]) => {
      const titles = new Map<string, string>(entries.map(({ id, data }) => [id, data.title]));
      return [
        ...[...titles.keys()]
          .filter((id) => !ids.includes(id))
          .map((id) => `it misses the ${kind} "${id}"`),
        ...listed
          .filter(({ id, name }) => titles.get(id) !== name)
          .map(({ id, name }) =>
            titles.has(id)
              ? `it calls "${id}" "${name}", and the ${kind} says "${titles.get(id)}"`
              : `"${id}" has no ${kind}`,
          ),
      ];
    }),
    ...titled.question
      .filter(({ id, data }) => data.lesson !== id)
      .map(({ id, data }) => `the question "${id}" names the lesson "${data.lesson}"`),
    ...titled.experiment
      .filter(({ id, data }) => data.question.id !== id)
      .map(({ id, data }) => `the experiment "${id}" names the question "${data.question.id}"`),
  ];
}

/**
 * The study path. SKILL.md lists the lessons in order, so the skill and the
 * site share it. A lesson's concepts are its question's. The build fails when a
 * problem misses a page or has two names, or when a harder level comes before
 * an easier one.
 */
export async function learningPath(): Promise<Stop[]> {
  const listed = listedProblems(skill);
  const problems = await mismatches(listed);
  if (problems.length) throw new Error(`SKILL.md's lesson list: ${problems.join("; ")}.`);

  const lessons = new Map((await getCollection("lessons")).map((l) => [l.id, l]));
  const questions = new Map((await getCollection("questions")).map((q) => [q.id, q]));
  const experiments = new Map((await getCollection("experiments")).map((e) => [e.id, e]));
  const conceptsById = new Map((await getCollection("concepts")).map((c) => [c.id, c]));
  const seen = new Set<string>();
  let rank = 0;
  const stops: Stop[] = [];
  for (const { id } of listed) {
    const question = questions.get(id)!;
    const level = LEVELS.find((l) => l.id === question.data.level)!;
    const levelRank = LEVELS.indexOf(level);
    if (levelRank < rank)
      throw new Error(`SKILL.md lists the ${level.id} lesson "${id}" after a harder one.`);
    rank = levelRank;
    const concepts = question.data.concepts.map((name) => {
      const concept = conceptsById.get(name);
      if (!concept) throw new Error(`The question "${question.id}" names no concept "${name}".`);
      return concept;
    });
    stops.push({
      lesson: lessons.get(id)!,
      question,
      experiment: experiments.get(id)!,
      level,
      introduces: concepts.filter((c) => !seen.has(c.id)),
      buildsOn: concepts.filter((c) => seen.has(c.id)),
    });
    for (const c of concepts) seen.add(c.id);
  }
  return stops;
}

/** The path split by level, as every index of the problems shows it. */
export async function learningLevels() {
  const path = await learningPath();
  return LEVELS.map((level) => ({
    ...level,
    stops: path.filter((stop) => stop.level.id === level.id),
  }));
}
