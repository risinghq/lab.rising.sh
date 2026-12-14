const WORDS_PER_MINUTE = 200;

/** Minutes to read a Markdown body. Code and diagram sources are not prose, so they do not count. */
export function readingMinutes(markdown: string): number {
  const prose = markdown.replace(/^```[\s\S]*?^```/gm, "");
  return Math.max(1, Math.round((prose.match(/\S+/g)?.length ?? 0) / WORDS_PER_MINUTE));
}
