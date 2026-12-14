import { getCollection, getEntries, type CollectionEntry } from "astro:content";
import { sortedQuestions } from "../questions.ts";
import type { Sim } from "./sim.ts";
import { SIMS } from "./sims.ts";

type Quiz = CollectionEntry<"quizzes">["data"];
type Topic = NonNullable<Quiz["topic"]>;

export interface Drill {
  id: string;
  title: string;
  /** What the drill is about. A drill of a lesson leaves that to the lesson. */
  summary?: string;
  /** `lesson` when a worked lesson has the same id. */
  group: "lesson" | Topic["group"];
  questions: Quiz["questions"];
  concepts: CollectionEntry<"concepts">[];
  sources: Quiz["sources"];
  sim?: Sim;
}

/** The groups of /drills/, in their order. */
export const GROUPS: Record<Drill["group"], string> = {
  lesson: "With a worked lesson",
  people: "Feeds and messages",
  media: "Files, search and media",
  money: "Money, bookings and scores",
  scale: "Running at scale",
};

/** Every drill: those of a lesson in the order of the practice questions, then the rest. */
export async function sortedDrills(): Promise<Drill[]> {
  const lessons = new Map((await getCollection("lessons")).map((l) => [l.id, l.data.title]));
  const order = (await sortedQuestions()).map((question) => question.data.lesson);
  const groups = Object.keys(GROUPS);
  const drills = await Promise.all(
    (await getCollection("quizzes")).map(async ({ id, data }) => {
      const lesson = lessons.get(id);
      if (!lesson === !data.topic)
        throw new Error(`The quiz "${id}" needs either a lesson of the same name or a topic.`);
      const drill: Drill = {
        id,
        title: lesson ?? data.topic!.title,
        summary: data.topic?.summary,
        group: data.topic?.group ?? "lesson",
        questions: data.questions,
        concepts: await getEntries(data.concepts),
        sources: data.sources,
        sim: SIMS[id],
      };
      return { drill, place: data.topic?.order ?? order.indexOf(id) };
    }),
  );
  return drills
    .sort(
      (a, b) => groups.indexOf(a.drill.group) - groups.indexOf(b.drill.group) || a.place - b.place,
    )
    .map(({ drill }) => drill);
}
