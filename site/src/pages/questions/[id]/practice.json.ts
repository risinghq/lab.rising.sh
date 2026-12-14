import type { APIRoute, GetStaticPaths } from "astro";
import type { CollectionEntry } from "astro:content";
import { practiceQuestion, sortedQuestions } from "../../../questions.ts";

export const getStaticPaths = (async () => {
  const questions = await sortedQuestions();
  return questions.map((entry) => ({ params: { id: entry.id }, props: { entry } }));
}) satisfies GetStaticPaths;

/** The question for the Worker, which judges answers against its points. */
export const GET: APIRoute<{ entry: CollectionEntry<"questions"> }> = async ({ props }) =>
  Response.json(await practiceQuestion(props.entry));
