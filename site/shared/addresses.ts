/** What a problem's own address holds below it. The problem itself is at the top. */
export type Part =
  | "lesson"
  | "further"
  | "drill"
  | "practice"
  | "example"
  | "review"
  | "experiment"
  | "experiment/design"
  | "experiment/files";

export const PROBLEMS = "/problems/";
export const CONCEPTS = "/concepts/";
export const METHOD = "/method/";
export const ACCOUNT = "/account/";

export const problemPage = (id: string, part?: Part) =>
  part ? `${PROBLEMS}${id}/${part}/` : `${PROBLEMS}${id}/`;

/** An exercise that belongs to no single problem. */
export const acrossPage = (id: string) => `${PROBLEMS}across/${id}/`;

export const conceptPage = (id: string) => `${CONCEPTS}${id}/`;

/** The question as the Worker reads it, so it judges by the points the page shows. */
export const questionFile = (id: string) => `${PROBLEMS}${id}/question.json`;
