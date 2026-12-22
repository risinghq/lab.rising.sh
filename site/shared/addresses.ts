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
/** The first thing to read in the list of problems. No problem can take this id. */
export const METHOD = `${PROBLEMS}method/`;
/** The short route for an interview that is near. No problem can take this id either. */
export const FIVE_DAYS = `${PROBLEMS}five-days/`;
export const ACCOUNT = "/account/";

export const problemPage = (id: string, part?: Part) =>
  part ? `${PROBLEMS}${id}/${part}/` : `${PROBLEMS}${id}/`;

/** An exercise that belongs to no single problem. */
export const acrossPage = (id: string) => `${PROBLEMS}across/${id}/`;

export const conceptPage = (id: string) => `${CONCEPTS}${id}/`;

/** The question as the Worker reads it, so it judges by the points the page shows. */
export const questionFile = (id: string) => `${PROBLEMS}${id}/question.json`;
