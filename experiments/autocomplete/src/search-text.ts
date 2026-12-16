/** Wikipedia's English projects: the desktop site and the mobile one. */
const PROJECTS = new Set(["en", "en.m"]);

/** Pages that are not articles: lists of files, talk pages, the site's own pages. */
const NAMESPACE =
  /^(special|file|image|category|template|wikipedia|help|portal|draft|module|mediawiki|user|talk|timedtext|book|education_program|gadget|topic|[a-z_]+_talk):/i;

const LONGEST = 100;

/**
 * The text a person would have typed to reach an article, or null for a row that is
 * not an English article. A title is "Star_Wars"; the text is "star wars".
 */
export function searchText(project: string, title: string): string | null {
  if (!PROJECTS.has(project)) return null;
  if (title === "Main_Page" || title === "-" || NAMESPACE.test(title)) return null;
  let decoded = title;
  if (title.includes("%")) {
    try {
      decoded = decodeURIComponent(title);
    } catch {
      return null;
    }
  }
  const text = decoded.replaceAll("_", " ").toLowerCase().trim();
  if (!text || text.length > LONGEST || /[\t\n\r\\]/.test(text)) return null;
  return text;
}
