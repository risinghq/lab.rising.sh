/** The kinds of page a reader can land on: the word above the title, and the words in the tab. */
export const KINDS = {
  lesson: { name: "Lesson", tab: "system design lesson" },
  concept: { name: "Concept", tab: "system design concept" },
  question: { name: "Interview question", tab: "system design interview question" },
  drill: { name: "Drill", tab: "system design drill" },
  review: { name: "Design review", tab: "system design review" },
  experiment: { name: "Experiment", tab: "system design experiment" },
};

export type Kind = keyof typeof KINDS;
