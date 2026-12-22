import { getCollection, getEntries, type CollectionEntry } from "astro:content";

/** Every design review, in their own order. */
export async function sortedReviews(): Promise<CollectionEntry<"reviews">[]> {
  return (await getCollection("reviews")).sort((a, b) => a.data.order - b.data.order);
}

/** A review as the stars know it: its record in the store, and a star for each fault. */
export function reviewStars({ id, data }: CollectionEntry<"reviews">) {
  const statements = data.sections.flatMap((section) => section.statements);
  return { id: `review-${id}`, questions: statements.filter(({ fault }) => fault) };
}

/** The one problem a review is about. A review of several has none. */
export function problemOf({ data }: CollectionEntry<"reviews">): string | undefined {
  return data.questions.length === 1 ? data.questions[0]!.id : undefined;
}

export function furtherReading({ data }: CollectionEntry<"reviews">) {
  return Promise.all([getEntries(data.concepts), getEntries(data.questions)]);
}
