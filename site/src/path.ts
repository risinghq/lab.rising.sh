import { getCollection, type CollectionEntry } from "astro:content";
import skill from "../../skills/system-design/SKILL.md?raw";

export const LEVELS = [
  {
    id: "foundation",
    label: "Foundation",
    blurb: "One service and one store. Learn the shape of an answer.",
  },
  {
    id: "intermediate",
    label: "Intermediate",
    blurb: "An index, a cache or a queue decides the design.",
  },
  {
    id: "advanced",
    label: "Advanced",
    blurb: "Scarce resources, outside systems and many writers at once.",
  },
] as const;

/** One lesson on the path, with the question that practises it. */
export interface Stop {
  lesson: CollectionEntry<"lessons">;
  question: CollectionEntry<"questions">;
  level: (typeof LEVELS)[number];
  /** Concepts no earlier lesson uses. */
  introduces: CollectionEntry<"concepts">[];
  /** Concepts an earlier lesson already used. */
  buildsOn: CollectionEntry<"concepts">[];
}

/** The lesson ids in the order SKILL.md lists them. */
function lessonOrder(markdown: string): string[] {
  return [...markdown.matchAll(/\(references\/lessons\/([a-z0-9-]+)\.md\)/g)].map((m) => m[1]);
}

/**
 * The study path. SKILL.md lists the lessons in order, so the skill and the
 * site share it. A lesson's concepts are its question's. The build fails when
 * the list misses a lesson, repeats one, names one that does not exist, or
 * puts a harder level before an easier one.
 */
export async function learningPath(): Promise<Stop[]> {
  const lessons = new Map((await getCollection("lessons")).map((l) => [l.id, l]));
  const questions = new Map((await getCollection("questions")).map((q) => [q.data.lesson, q]));
  const order = lessonOrder(skill);
  const problems = [
    ...order.filter((id, i) => order.indexOf(id) !== i).map((id) => `lists "${id}" twice`),
    ...order.filter((id) => !lessons.has(id)).map((id) => `lists "${id}", which has no lesson`),
    ...[...lessons.keys()].filter((id) => !order.includes(id)).map((id) => `misses "${id}"`),
    ...order
      .filter((id) => !questions.has(id))
      .map((id) => `lists "${id}", which no question practises`),
  ];
  if (questions.size !== (await getCollection("questions")).length)
    problems.push("has a lesson that two questions practise");
  if (problems.length) throw new Error(`SKILL.md's lesson list ${problems.join("; ")}.`);

  const conceptsById = new Map((await getCollection("concepts")).map((c) => [c.id, c]));
  const seen = new Set<string>();
  let rank = 0;
  const stops: Stop[] = [];
  for (const id of order) {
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
      level,
      introduces: concepts.filter((c) => !seen.has(c.id)),
      buildsOn: concepts.filter((c) => seen.has(c.id)),
    });
    for (const c of concepts) seen.add(c.id);
  }
  return stops;
}
