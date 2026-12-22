import { getCollection, getEntries, type CollectionEntry } from "astro:content";
import { learningPath, type Stop } from "../path.ts";
import type { Sim } from "./sim.ts";
import { SIMS } from "./sims.ts";

type Quiz = CollectionEntry<"quizzes">["data"];

export interface Drill {
  id: string;
  title: string;
  summary: string;
  /** The problem it drills. A drill on a topic of its own has none. */
  problem?: Stop;
  questions: Quiz["questions"];
  concepts: CollectionEntry<"concepts">[];
  sources: Quiz["sources"];
  sim?: Sim;
}

/** Every drill: those of the problems in the order of the path, then the topics. */
export async function sortedDrills(): Promise<Drill[]> {
  const path = await learningPath();
  const drills = await Promise.all(
    (await getCollection("quizzes")).map(async ({ id, data }) => {
      const problem = path.find((stop) => stop.lesson.id === id);
      const about = problem?.question.data ?? data.topic;
      if (!about || (problem && data.topic))
        throw new Error(`The quiz "${id}" needs either a lesson of the same name or a topic.`);
      const drill: Drill = {
        id,
        title: about.title,
        summary: about.summary,
        problem,
        questions: data.questions,
        concepts: await getEntries(data.concepts),
        sources: data.sources,
        sim: SIMS[id],
      };
      const place = problem ? path.indexOf(problem) : path.length + data.topic!.order;
      return { drill, place };
    }),
  );
  return drills.sort((a, b) => a.place - b.place).map(({ drill }) => drill);
}
