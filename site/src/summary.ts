/** The part of a summary that says what a page is about. The rest of it is on the page. */
export const firstSentence = (summary: string) =>
  summary.match(/^.*?[.?!](?=\s|$)/)?.[0] ?? summary;
