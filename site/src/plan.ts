import { getCollection, getEntry, type CollectionEntry } from "astro:content";
import { totalMinutes } from "../shared/steps.ts";
import { learningPath, type Stop } from "./path.ts";
import { readingMinutes } from "./reading-time.ts";

export interface Day {
  problem: Stop;
  /** What the reader does first: the lesson, or the timed run without it. */
  first: "lesson" | "practice";
  why: string;
  lessonMinutes: number;
  practiceMinutes: number;
}

/** The short route for a reader whose interview is near, with the time each day takes. */
export async function fiveDays() {
  const plan = await getEntry("plans", "five-days");
  if (!plan) throw new Error("skills/system-design/references/plans/five-days.md is missing");
  const path = await learningPath();
  const days = plan.data.days.map(({ problem: { id }, first, why }): Day => {
    const problem = path.find((stop) => stop.question.id === id);
    if (!problem) throw new Error(`The five-day plan names no problem "${id}".`);
    return {
      problem,
      first,
      why,
      lessonMinutes: readingMinutes(problem.lesson.body ?? ""),
      practiceMinutes: totalMinutes(problem.question.data.steps),
    };
  });
  const used = new Set(days.flatMap(({ problem }) => problem.question.data.concepts));
  const leftOut: CollectionEntry<"concepts">[] = (await getCollection("concepts"))
    .filter(({ id }) => !used.has(id))
    .sort((a, b) => a.data.title.localeCompare(b.data.title));
  return { plan, days, leftOut };
}
