import type { ComponentProps } from "astro/types";
import { acrossPage, problemPage } from "../../shared/addresses.ts";
import type StarRow from "../components/drills/StarRow.astro";
import { sortedDrills } from "./catalog.ts";
import { problemOf, reviewStars, sortedReviews } from "./reviews.ts";

/** A drill or a design review, as a list shows it. */
export interface Exercise {
  title: string;
  summary: string;
  href: string;
  kind: "Drill" | "Design review";
  /** How much there is to do, as "5 questions". */
  size: string;
  stars: ComponentProps<typeof StarRow>["drill"];
  /** It belongs to no single problem. */
  across: boolean;
}

/** Every exercise that earns stars: the drills in their order, then the reviews. */
export async function sortedExercises(): Promise<Exercise[]> {
  const drills = (await sortedDrills()).map(
    ({ id, title, summary, problem, questions, sim }): Exercise => ({
      title,
      summary,
      href: problem ? problemPage(id, "drill") : acrossPage(id),
      kind: "Drill",
      size: `${questions.length} questions`,
      stars: { id, questions: questions.map((question) => ({ id: question.id })), sim },
      across: !problem,
    }),
  );
  const reviews = (await sortedReviews()).map((review): Exercise => {
    const problem = problemOf(review);
    const stars = reviewStars(review);
    return {
      title: review.data.title,
      summary: review.data.summary,
      href: problem ? problemPage(problem, "review") : acrossPage(review.id),
      kind: "Design review",
      size: `${stars.questions.length} faults to find`,
      stars,
      across: !problem,
    };
  });
  return [...drills, ...reviews];
}
