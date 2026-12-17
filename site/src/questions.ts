import { getCollection, type CollectionEntry } from "astro:content";
import interviewer from "../../skills/system-design/references/interview/rules.md?raw";
import type { PracticeQuestion } from "../shared/question.ts";
import { totalMinutes } from "../shared/steps.ts";
import { learningPath } from "./path.ts";

/** The questions in the order of the lessons they practise. */
export async function sortedQuestions(): Promise<CollectionEntry<"questions">[]> {
  return (await learningPath()).map((stop) => stop.question);
}

/**
 * Questions and steps name concepts by id. A typo would render a dead link,
 * so the build fails on an id with no concept page.
 */
export async function conceptLookup(): Promise<(id: string) => CollectionEntry<"concepts">> {
  const byId = new Map((await getCollection("concepts")).map((c) => [c.id, c]));
  return (id) => {
    const entry = byId.get(id);
    if (!entry)
      throw new Error(`No concept page for "${id}" in skills/system-design/references/concepts/`);
    return entry;
  };
}

/** The question as a practice run needs it. The page and the interviewer read the same one. */
export async function practiceQuestion({
  id,
  data,
}: CollectionEntry<"questions">): Promise<PracticeQuestion> {
  const { title, brief, scale, functional, nonFunctional, outOfScope, steps } = data;
  const concept = await conceptLookup();
  const conceptTitles = Object.fromEntries(
    steps
      .flatMap((step) => step.points.map((point) => point.concept))
      .filter((name) => name !== undefined)
      .map((name) => [name, concept(name).data.title]),
  );
  return {
    id,
    title,
    brief,
    scale,
    functional,
    nonFunctional,
    outOfScope,
    minutes: totalMinutes(steps),
    steps,
    conceptTitles,
    interviewer,
  };
}
